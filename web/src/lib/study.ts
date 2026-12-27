export const LICENCES = [
  { id: "CC-BY-4.0", name: "CC BY 4.0", what: "Anyone can use it if they credit you. The usual choice for research data." },
  { id: "CC0-1.0", name: "CC0", what: "No conditions at all. Several data repositories ask for it." },
  { id: "CC-BY-NC-4.0", name: "CC BY-NC 4.0", what: "Credit you, and no commercial use." },
  { id: "ODbL-1.0", name: "ODbL", what: "Credit you, and share improved databases the same way." },
];

export const STATUS: Record<string, { label: string; chip: string; dot: string }> = {
  new: { label: "New", chip: "bg-gray-100 text-gray-700", dot: "#717c6d" },
  approved: { label: "Approved", chip: "bg-moss-50 text-moss-700", dot: "#2f7d55" },
  flagged: { label: "Flagged", chip: "bg-brand-100 text-brand-800", dot: "#dd8207" },
  rejected: { label: "Rejected", chip: "bg-red-50 text-red-700", dot: "#b91c1c" },
};
