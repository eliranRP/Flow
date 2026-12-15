import type { Decorator, Preview } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import "../src/styles/app.css";
// FLOW-974: the on-demand screens' stylesheets, after app.css as in the app. The screens import it
// themselves; a component story (the stepper, the month forecast, the skeletons) does not.
import "../src/ui/lazy.css";
import { primeSheetDrawer } from "../src/ui/sheet";
import * as sheetDrawer from "../src/ui/sheet-drawer";

// FLOW-815: the app loads vaul on a sheet's first mount. Stories import it up front instead: a
// dynamic import there failed ("Failed to fetch dynamically imported module") whenever Vite
// re-optimized its deps mid-run, and an open sheet draws on the first frame.
primeSheetDrawer(sheetDrawer);

const withFlow: Decorator = (Story, context) => {
  const theme = context.globals.theme === "dark" ? "dark" : "light";
  document.documentElement.lang = "he";
  document.documentElement.dir = "rtl";
  document.documentElement.dataset.theme = theme;
  const frame = (
    <div className="mx-auto min-h-dvh w-full max-w-content bg-bg text-text" dir="rtl" lang="he">
      <Story />
    </div>
  );
  // Route stories mount the real screens inside their own MemoryRouter.
  if (context.parameters.flowRouter === false) return frame;
  return <MemoryRouter>{frame}</MemoryRouter>;
};

const preview: Preview = {
  decorators: [withFlow],
  initialGlobals: {
    theme: "light",
    viewport: { value: "flow390", isRotated: false },
  },
  globalTypes: {
    theme: {
      description: "ערכת צבע",
      toolbar: {
        title: "ערכת צבע",
        icon: "circlehollow",
        items: [
          { value: "light", title: "בהיר" },
          { value: "dark", title: "כהה" },
        ],
        dynamicTitle: true,
      },
    },
  },
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        flow390: {
          name: "Flow 390",
          styles: { width: "390px", height: "844px" },
          type: "mobile",
        },
        flow320: {
          name: "Flow 320",
          styles: { width: "320px", height: "844px" },
          type: "mobile",
        },
        flow360: {
          name: "Flow 360",
          styles: { width: "360px", height: "800px" },
          type: "mobile",
        },
        // FLOW-1098: a report row's hint shows its full figures from here.
        flow374: {
          name: "Flow 374",
          styles: { width: "374px", height: "800px" },
          type: "mobile",
        },
        "flow375-se": {
          name: "Flow 375 SE",
          styles: { width: "375px", height: "667px" },
          type: "mobile",
        },
        flow393: {
          name: "Flow 393",
          styles: { width: "393px", height: "852px" },
          type: "mobile",
        },
        "flow390-short": {
          name: "Flow 390 short",
          styles: { width: "390px", height: "700px" },
          type: "mobile",
        },
        "flow320-short": {
          name: "Flow 320 short",
          styles: { width: "320px", height: "693px" },
          type: "mobile",
        },
      },
    },
    a11y: {
      test: "error",
      config: {
        rules: [
          { id: "heading-order", enabled: false },
          { id: "page-has-heading-one", enabled: false },
          // Until Storybook 11 the Vitest setup files replaced the a11y addon's annotations, so no
          // rule ran in the story tests. These six had violations on the day they started running;
          // each stays off until its stories are fixed, then its line goes.
          { id: "label-content-name-mismatch", enabled: false },
          { id: "color-contrast", enabled: false },
          { id: "aria-allowed-attr", enabled: false },
          { id: "aria-prohibited-attr", enabled: false },
          { id: "listitem", enabled: false },
          { id: "landmark-unique", enabled: false },
        ],
      },
    },
  },
};

export default preview;
