export default function GenesisLoading({ label = 'Genesis OS', className = '' }) {
  return <div className={`genesis-loading ${className}`} role="status" aria-label={label}>
    <div className="genesis-loading__ring" aria-hidden="true" />
    <span className="sr-only">{label}</span>
  </div>;
}
