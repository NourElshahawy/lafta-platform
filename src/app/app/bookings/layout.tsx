import { Workspace } from "../shell/workspace";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Workspace systemKey="booking">{children}</Workspace>;
}
