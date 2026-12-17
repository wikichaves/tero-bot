// No property grant (including a failed lookup) means no supplier delivery.
export function supplierRecipients<T extends {id: string; role: string}>(
  recipients: T[], metric: string, propertyId: string,
  grants: {profile_id: string; property_id: string}[] | null,
): T[] {
  if (metric !== "power_outage" || !propertyId || !grants) return [];
  const allowed = new Set(grants.filter(g => g.property_id === propertyId).map(g => g.profile_id));
  return recipients.filter(r => r.role === "proveedor" && allowed.has(r.id));
}
