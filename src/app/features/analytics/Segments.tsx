/** Le choix d'un angle de lecture, dans l'en-tête d'un bloc. Même matière que
 *  la période du tableau de bord. */
export function Segments<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (value: V) => void;
}) {
  return (
    <div className="dash-period" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="dash-period-btn"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
