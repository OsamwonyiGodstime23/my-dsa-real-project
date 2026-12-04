export const mockEvents = [
  {
    id: "lagos-tech-meetup",
    title: "Lagos Tech Meetup",
    city: "Lagos",
    venue: "Civic Centre",
    date: "2027-05-10",
    published: true,
    tiers: [
      { id: "lagos-general", name: "General", priceCents: 500000, capacity: 100, sold: 12, available: 88 },
      { id: "lagos-vip", name: "VIP", priceCents: 250000, capacity: 20, sold: 20, available: 0 }
    ]
  },
  {
    id: "abuja-jazz-night",
    title: "Abuja Jazz Night",
    city: "Abuja",
    venue: "Blue Room",
    date: "2027-06-01",
    published: true,
    tiers: [
      { id: "abuja-standard", name: "Standard", priceCents: 25000, capacity: 80, sold: 26, available: 54 }
    ]
  },
  {
    id: "port-harcourt-food-festival",
    title: "Port Harcourt Food Festival",
    city: "Port Harcourt",
    venue: "Garden City Arena",
    date: "2027-07-14",
    published: true,
    tiers: [
      { id: "ph-entry", name: "Entry", priceCents: 150000, capacity: 60, sold: 60, available: 0 }
    ]
  }
];
