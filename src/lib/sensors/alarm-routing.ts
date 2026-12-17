export function coversAdmin(admin: number | null, recipient: number | null, messageId?: string) {
  return admin !== null && admin > 0 && recipient === admin && !!messageId;
}

export function batchCovered(results: {adminAccepted: boolean}[]) {
  return results.length > 0 && results.every(result => result.adminAccepted);
}
