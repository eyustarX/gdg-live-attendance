export function GoogleBar({ className = "" }: { className?: string }) {
  return (
    <div className={`grid grid-cols-4 h-1.5 w-full ${className}`} aria-hidden="true">
      <div className="bg-[#4285F4]" />
      <div className="bg-[#EA4335]" />
      <div className="bg-[#FBBC05]" />
      <div className="bg-[#34A853]" />
    </div>
  );
}

export function GoogleDots({ size = "sm" }: { size?: "sm" | "md" }) {
  const dim = size === "md" ? "w-2.5 h-2.5" : "w-2 h-2";
  return (
    <span className="inline-flex items-center gap-1.5" aria-hidden="true">
      <span className={`${dim} rounded-full bg-[#4285F4]`} />
      <span className={`${dim} rounded-full bg-[#EA4335]`} />
      <span className={`${dim} rounded-full bg-[#FBBC05]`} />
      <span className={`${dim} rounded-full bg-[#34A853]`} />
    </span>
  );
}
