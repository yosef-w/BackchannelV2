/**
 * /r/<handle>/<role-slug> — a link to one role on a sponsor's link. The
 * slug is the title plus the job id's first 8 hex chars; a stale title
 * still finds the role by that prefix (lib/sponsorLinkFlow findRole).
 * Anything that isn't a role slug (card.jpg, qr.svg) opens the sponsor.
 */
import { LinkRouteScreen } from "@/components/sponsorLinks/LinkRouteScreen";

export default LinkRouteScreen;
