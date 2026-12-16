import type { ReactNode } from "react";

/** Big page title with a short line under it, and optional buttons on the right. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-4xl sm:text-5xl font-medium tracking-[-0.02em] text-black">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-[15px] text-zinc-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** White rounded box with a header (icon, title, short help line) and its content. */
export function Panel({
  icon,
  title,
  description,
  actions,
  children,
  className = "",
  bodyClassName = "",
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`rounded-3xl bg-white min-w-0 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 sm:px-6 pt-5 sm:pt-6">
        <div className="flex items-start gap-3 min-w-0">
          {icon && <span className="grid place-items-center size-9 shrink-0 rounded-xl bg-indigo-50 text-indigo-600">{icon}</span>}
          <div className="min-w-0">
            <h2 className="text-lg font-medium leading-tight tracking-[-0.01em] text-black">{title}</h2>
            {description && <p className="mt-1 text-[13px] leading-snug text-zinc-500">{description}</p>}
          </div>
        </div>
        {actions}
      </div>
      <div className={`px-5 sm:px-6 pb-5 sm:pb-6 pt-4 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

/** Small number tile for the top of a page. */
export function Stat({ label, value, tone = "default", icon }: { label: string; value: ReactNode; tone?: "default" | "good" | "warn"; icon?: ReactNode }) {
  const color = tone === "good" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : "text-black";
  return (
    <div className="rounded-3xl bg-white px-4 py-4 sm:px-6 sm:py-5 min-w-0">
      <div className="flex items-center justify-between gap-2 text-[13px] text-zinc-500">
        <span className="truncate">{label}</span>
        {icon && <span className="hidden min-[400px]:inline text-zinc-400">{icon}</span>}
      </div>
      <div className={`mt-1 text-3xl font-medium tracking-[-0.02em] ${color}`}>{value}</div>
    </div>
  );
}

/** Slim coloured message line (info, warning or error). */
export function Notice({ tone = "info", icon, children }: { tone?: "info" | "warn" | "error"; icon?: ReactNode; children: ReactNode }) {
  const styles = {
    info: "bg-indigo-50 text-indigo-800",
    warn: "bg-amber-50 text-amber-900",
    error: "bg-red-50 text-red-700",
  }[tone];
  return (
    <p className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm ${styles}`}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <span>{children}</span>
    </p>
  );
}
