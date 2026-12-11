/** Casa Bosque's common gate, NOT the individual house doors. */
export const API_ORIGIN = "https://euapi.ttlock.com";
export const TIME_ZONE = "America/Montevideo";
export const CASA_BOSQUE_PROPERTIES = Object.freeze({
  "f0b44a3d-f305-4245-b3fb-d0f51a27d626": "Casa Bosque 1",
  "34fce1d1-77d9-4d56-855c-5974ae850e6d": "Casa Bosque 2",
  "6ce9b39c-e971-43f0-890c-73c64968b074": "Casa Bosque 3",
  "3be4b8e8-eefb-4832-9aa1-9e0f769dd947": "Casa Bosque 4",
});
export const MODULES = Object.freeze([
  Object.freeze({ lockId: 37473398, name: "Afuera" }),
  Object.freeze({ lockId: 37472930, name: "Adentro" }),
]);
export const isCasaBosqueLock = (id: unknown): id is number =>
  typeof id === "number" && MODULES.some((item) => item.lockId === id);
