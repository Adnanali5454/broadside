/** Page padding for every admin screen. The full-bleed email editor offsets it with -m-4 / md:-m-8. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="p-4 md:p-8">{children}</div>
}
