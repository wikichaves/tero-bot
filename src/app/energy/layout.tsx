import { PowerAlerts } from "./open-alerts";
import { requireEnergyProfile } from "@/lib/auth";
import { SiteHeader } from "@/components/site-header";

export default async function EnergyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const profile = await requireEnergyProfile();
  return (
    <div className="flex flex-1 flex-col">
      {profile.role !== "proveedor" && <SiteHeader profile={profile} />}
      <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">{profile.role !== "proveedor" && <PowerAlerts />}{children}</main>
    </div>
  );
}
