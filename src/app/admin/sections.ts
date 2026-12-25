export const sections = [
  {
    key: "peoplePlaces",
    cards: [
      { key: "users", href: "/admin/users" },
      { key: "properties", href: "/admin/properties" },
    ],
  },
  {
    key: "devices",
    cards: [
      { key: "tuya", href: "/admin/tuya" },
      { key: "ttlock", href: "/admin/ttlock" },
      { key: "locks", href: "/admin/tuya/lock" },
      { key: "alarms", href: "/admin/alarms" },
    ],
  },
  {
    key: "whatsapp",
    cards: [{ key: "whatsapp", href: "/admin/whatsapp" }],
  },
] as const;
