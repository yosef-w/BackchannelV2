import type { SponsorLink } from "@/lib/sponsorLinks";

export const LINK: SponsorLink = {
  handle: "yosef",
  url: "https://backchannel.it.com/r/yosef",
  status: "active",
  intro: null,
  name_display: "first_initial",
  show_photo: true,
  indexable: false,
  max_open: 10,
  open_count: 3,
  public_name: "Yosef W.",
  roles: [],
  stats_7d: { views: 142, requests: 9, connected: 4 },
  web_requests_waiting: 0,
};

export const ROLES: SponsorLink["roles"] = [
  { job_id: "j1", title: "Senior Product Designer", location: "New York", show_on_link: true, url: "https://backchannel.it.com/r/yosef/senior-product-designer-j1" },
  { job_id: "j2", title: "Staff Engineer", location: null, show_on_link: false, url: "https://backchannel.it.com/r/yosef/staff-engineer-j2" },
];
