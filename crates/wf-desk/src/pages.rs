//! Los archivos de la app, que van adentro del programa.

use std::borrow::Cow;
use std::path::PathBuf;

static INSIDE: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/page.rs"));

pub enum Pages {
    Inside,
    /// Mientras se programa, y para las pruebas.
    Folder(PathBuf),
}

impl Pages {
    pub fn read(&self, name: &str) -> Option<Cow<'static, [u8]>> {
        match self {
            Self::Inside => INSIDE
                .iter()
                .find(|(known, _)| *known == name)
                .map(|(_, content)| Cow::Borrowed(*content)),
            Self::Folder(folder) => std::fs::read(folder.join(name)).ok().map(Cow::Owned),
        }
    }

    /// Lo que pide `_headers` que se mande con cada dirección. La política va escrita en cada página.
    pub fn headers(&self) -> Vec<Rule> {
        let text = self.read("_headers").unwrap_or_default();
        rules(&String::from_utf8_lossy(&text))
    }
}

/// Qué direcciones, y qué se les suma. Las que terminan en `*` son todas las que empiezan así.
pub struct Rule {
    route: String,
    pub name: String,
    pub value: String,
}

impl Rule {
    pub fn covers(&self, address: &str) -> bool {
        match self.route.strip_suffix('*') {
            Some(start) => address.starts_with(start),
            None => address == self.route,
        }
    }
}

fn rules(text: &str) -> Vec<Rule> {
    let mut route = "";
    let mut rules = Vec::new();
    for line in text.lines() {
        if line.starts_with('/') {
            route = line.trim_end();
        } else if let Some((name, value)) =
            line.strip_prefix("  ").and_then(|it| it.split_once(": "))
        {
            rules.push(Rule {
                route: route.to_owned(),
                name: name.to_owned(),
                value: value.to_owned(),
            });
        }
    }
    rules
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_published_headers() {
        let rules = rules(include_str!("../../../apps/web/public/_headers"));
        let sent = |address: &str, name: &str| {
            let found = rules.iter().rfind(|rule| rule.covers(address) && rule.name == name);
            found.map(|rule| rule.value.as_str())
        };
        assert_eq!(sent("/", "Cross-Origin-Embedder-Policy"), Some("require-corp"));
        assert_eq!(sent("/assets/uno.js", "Cross-Origin-Opener-Policy"), Some("same-origin"));
        assert!(sent("/assets/uno.js", "Cache-Control").unwrap().contains("immutable"));
        assert_eq!(sent("/licencias.txt", "Cache-Control"), None);
    }
}
