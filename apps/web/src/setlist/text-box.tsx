interface TextBoxProps {
  label: string;
  value: string;
  placeholder: string;
  longest: number;
  onChange: (text: string) => void;
}

/** Un renglón para escribir, con su nombre arriba. */
export const TextBox = ({ label, value, placeholder, longest, onChange }: TextBoxProps) => (
  <label className="block text-[0.9375rem] text-soft">
    {label}
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      maxLength={longest}
      autoCapitalize="sentences"
      autoComplete="off"
      enterKeyHint="done"
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      className="mt-2 block h-13 w-full rounded-xl bg-deep px-4 text-lg font-medium text-ink inset-ring inset-ring-line select-text placeholder:font-normal placeholder:text-soft/70"
    />
  </label>
);
