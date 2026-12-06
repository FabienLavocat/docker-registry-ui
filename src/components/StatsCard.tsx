interface StatsCardProps {
  label: string;
  value: string;
  caption?: string;
  icon: string;
}

export function StatsCard({ label, value, caption, icon }: StatsCardProps) {
  return (
    <div className="stat-card">
      <div className="stat-card-top">
        <span>{label}</span>
        <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
      </div>
      <div className="stat-value-row">
        <strong>{value}</strong>
        {caption && <span>{caption}</span>}
      </div>
    </div>
  );
}
