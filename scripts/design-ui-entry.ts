import * as renderer from "@ccxp-lite/ui/renderer";
import * as controller from "@ccxp-lite/ui/controller";
import * as buttons from "@ccxp-lite/ui/buttons";
import {
  createClassicChevronIcon,
  createSearchIcon,
  createBreadcrumbChevronIcon,
  createExternalLinkIcon,
  createFavoriteStarIcon,
  createBackIcon,
  createForwardIcon,
  createCategoryIcon,
  createAudioIcon,
  createPasswordVisibilityIcon,
  createLandingExternalLinkIcon,
  createAnnouncementMegaphoneIcon,
} from "@ccxp-lite/ui/icons";
import * as display from "@ccxp-lite/ui/display";
import * as popover from "@ccxp-lite/ui/popover";
import * as fields from "@ccxp-lite/ui/fields";
import * as dialog from "@ccxp-lite/ui/dialog";
import { mountSearchSelect } from "@ccxp-lite/ui/search-select";

globalThis.CCXP_LITE ??= {};
const namespace = globalThis.CCXP_LITE;
namespace.uiRenderer = renderer;
namespace.uiController = controller;
namespace.uiButtons = buttons;
namespace.uiIcons = {
  createClassicChevronIcon,
  createSearchIcon,
  createBreadcrumbChevronIcon,
  createExternalLinkIcon,
  createFavoriteStarIcon,
  createBackIcon,
  createForwardIcon,
  createCategoryIcon,
  createAudioIcon,
  createPasswordVisibilityIcon,
  createLandingExternalLinkIcon,
  createAnnouncementMegaphoneIcon,
};
namespace.uiDisplay = display;
namespace.loginFieldView = fields;
namespace.sidebarDialogView = dialog;
namespace.uiSearchSelect = { mountSearchSelect };
function registerPopover<T extends Node>(mounted: {
  element: T;
  destroy: () => void;
}): { element: T; destroy: () => void } {
  namespace.sharedDom?.addCleanupTask(mounted.destroy, mounted.element.ownerDocument ?? undefined);
  return mounted;
}
namespace.uiPopover = {
  mountInfoPopover: (...args) => registerPopover(popover.mountInfoPopover(...args)),
  mountInfoPopoverContent: (...args) => registerPopover(popover.mountInfoPopoverContent(...args)),
  buildInfoPopover: (...args) => registerPopover(popover.mountInfoPopover(...args)).element,
  buildInfoPopoverContent: (...args) =>
    registerPopover(popover.mountInfoPopoverContent(...args)).element,
};
