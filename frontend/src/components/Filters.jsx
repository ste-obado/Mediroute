export default function Filters({ services, filters, onChange }) {
  const toggleService = (slug) => {
    const has = filters.services.includes(slug);
    onChange({
      ...filters,
      services: has ? filters.services.filter((s) => s !== slug) : [...filters.services, slug],
    });
  };

  return (
    <div className="filters" role="group" aria-label="Filter hospitals">
      <button
        className={`chip${filters.open24h ? " is-on" : ""}`}
        aria-pressed={filters.open24h}
        onClick={() => onChange({ ...filters, open24h: !filters.open24h })}
      >
        Open 24 hours
      </button>
      {services.map((s) => (
        <button
          key={s.slug}
          className={`chip${filters.services.includes(s.slug) ? " is-on" : ""}`}
          aria-pressed={filters.services.includes(s.slug)}
          onClick={() => toggleService(s.slug)}
        >
          {s.name}
        </button>
      ))}
    </div>
  );
}
