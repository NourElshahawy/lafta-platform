// Every settings page sits in one container of a comfortable width (design polish of 2026-11-13).
// Display only: each page checks its own permissions.
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <div className="settings-shell">{children}</div>;
}
