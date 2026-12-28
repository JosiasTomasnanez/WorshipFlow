//! Lo que tienen que escribir los demás en su navegador para llegar a esta compu.

use std::net::{IpAddr, Ipv4Addr, UdpSocket};

use if_addrs::{IfAddr, Ifv4Addr};

/// Redes que arma la propia compu para otros programas: por ahí no llega nadie de la banda.
const INNER: [&str; 11] = [
    "vethernet",
    "virtualbox",
    "vmware",
    "vboxnet",
    "vmnet",
    "docker",
    "br-",
    "veth",
    "virbr",
    "tun",
    "utun",
];

/// Las redes por las que puede llegar alguien de la banda.
pub fn nets() -> Vec<Ifv4Addr> {
    let found = if_addrs::get_if_addrs().unwrap_or_default().into_iter();
    found
        .filter(|one| !is_inner(&one.name) && !one.is_loopback() && !one.is_link_local())
        .filter_map(|one| match one.addr {
            IfAddr::V4(net) => Some(net),
            IfAddr::V6(_) => None,
        })
        .collect()
}

/// De la más probable a la menos: primero la que esta compu usa para salir, y después las de una casa.
pub fn all() -> Vec<String> {
    let found = if_addrs::get_if_addrs().unwrap_or_default().into_iter();
    let found = found.filter(|one| !is_inner(&one.name)).map(|one| one.ip());
    sorted(found, main_one()).iter().map(Ipv4Addr::to_string).collect()
}

fn sorted(found: impl Iterator<Item = IpAddr>, main: Option<Ipv4Addr>) -> Vec<Ipv4Addr> {
    let mut found: Vec<Ipv4Addr> = found
        .filter_map(|address| match address {
            IpAddr::V4(address) => Some(address),
            IpAddr::V6(_) => None,
        })
        // Las que empiezan con 169 se las pone sola una placa que no encontró ninguna red.
        .filter(|address| !address.is_loopback() && !address.is_link_local())
        .collect();
    found.sort_by_key(|address| (Some(*address) != main, !address.is_private()));
    found.dedup();
    found
}

fn is_inner(name: &str) -> bool {
    let name = name.to_lowercase();
    INNER.iter().any(|start| name.starts_with(start))
}

/// No manda nada: solo le pregunta al sistema por dónde saldría.
fn main_one() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(10, 255, 255, 255), 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(address) => Some(address),
        IpAddr::V6(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_first_the_one_that_goes_out() {
        let found = ["127.0.0.1", "169.254.3.4", "100.64.0.3", "10.0.0.4", "::1", "192.168.0.12"];
        let found = || found.iter().map(|text| text.parse().unwrap());
        let text = |main: Option<&str>| {
            let main = main.map(|text| text.parse().unwrap());
            sorted(found(), main).iter().map(Ipv4Addr::to_string).collect::<Vec<_>>().join(" ")
        };
        assert_eq!(text(Some("192.168.0.12")), "192.168.0.12 10.0.0.4 100.64.0.3");
        assert_eq!(text(None), "10.0.0.4 192.168.0.12 100.64.0.3");
    }

    #[test]
    fn leaves_out_the_networks_of_other_programs() {
        for name in ["vEthernet (WSL)", "VirtualBox Host-Only", "docker0", "utun3"] {
            assert!(is_inner(name), "{name}");
        }
        for name in ["Wi-Fi", "Ethernet", "en0", "wlan0", "eth0"] {
            assert!(!is_inner(name), "{name}");
        }
    }
}
