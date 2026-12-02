import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import { ConnectionsScreen } from "./flow-screens";
import { StoryRoute } from "../ui/story-route";
import { ViewerPreview } from "../use-is-viewer";
import { ExampleBar, pagesBusiness } from "../ui/screen-stories-support";

const meta = {
  title: "Screens/Routes",
  parameters: { flowRouter: false },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConnectionsAssistantConnected: Story = {
  name: "Assistant connected",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen
        sample={{
          name: "בית הספר אלון",
          email: "owner@example.com",
          assistant: { state: "connected" },
        }}
      />
    </StoryRoute>
  ),
};

const assistantBusiness = {
  name: "בית הספר אלון",
  email: "owner@example.com",
};

export const ConnectionsAssistantEmpty: Story = {
  name: "Assistant empty",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={{ ...assistantBusiness, assistant: { state: "empty" } }} />
    </StoryRoute>
  ),
};

export const ConnectionsAssistantLoading: Story = {
  name: "Assistant loading",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={{ ...assistantBusiness, assistant: { state: "loading" } }} />
    </StoryRoute>
  ),
};

export const ConnectionsAssistantError: Story = {
  name: "Assistant error",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={{ ...assistantBusiness, assistant: { state: "error" } }} />
    </StoryRoute>
  ),
};

export const ConnectionsAssistantExpired: Story = {
  name: "Assistant expired",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={{ ...assistantBusiness, assistant: { state: "expired" } }} />
    </StoryRoute>
  ),
};

export const ConnectionsAssistantNoCompany: Story = {
  name: "Assistant no company",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={{ ...assistantBusiness, name: null, noCompany: true, assistant: { state: "no-company" } }} />
    </StoryRoute>
  ),
};

export const ConnectionsSyncError: Story = {
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen
        sample={{
          name: "בית הספר אלון",
          email: "owner@example.com",
        }}
      />
    </StoryRoute>
  ),
};

export const Connections: Story = {
  name: "Connections",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={pagesBusiness} />
    </StoryRoute>
  ),
};

export const ConnectionsReconnect: Story = {
  name: "Connections, reconnect",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={{ ...pagesBusiness, mercuryLastError: "auth", assistant: { state: "expired" } }} />
    </StoryRoute>
  ),
};

export const ConnectionsLoading: Story = {
  name: "Connections, loading",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen
        sample={{
          ...pagesBusiness,
          mercury: "loading",
          jev: { ...pagesBusiness.jev, status: "loading" },
          assistant: { state: "loading" },
        }}
      />
    </StoryRoute>
  ),
};

/** FLOW-1137: the page itself loads in its grouped shape (בנק, עזרים), not generic list rows. */
export const ConnectionsPageLoading: Story = {
  name: "Connections, page loading",
  render: () => (
    <StoryRoute entry="/settings/connections?preview=loading" tabs>
      <ExampleBar />
      <ConnectionsScreen />
    </StoryRoute>
  ),
  play: async () => {
    await waitFor(() => expect(document.querySelector(".ui-grouped-skel")).not.toBeNull());
  },
};

export const ConnectionsError: Story = {
  name: "Connections, error",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ConnectionsScreen
        sample={{
          ...pagesBusiness,
          mercury: "error",
          jev: { ...pagesBusiness.jev, status: "error" },
          assistant: { state: "error" },
        }}
      />
    </StoryRoute>
  ),
};

export const ConnectionsViewer: Story = {
  name: "Connections, viewer",
  render: () => (
    <StoryRoute entry="/settings/connections" tabs>
      <ExampleBar />
      <ViewerPreview>
        <ConnectionsScreen sample={pagesBusiness} />
      </ViewerPreview>
    </StoryRoute>
  ),
};

export const ConnectionsNoCompany: Story = {
  name: "Connections, no company",
  render: () => (
    <StoryRoute entry="/settings/connections?preview=empty" tabs>
      <ExampleBar />
      <ConnectionsScreen sample={{ ...pagesBusiness, name: null, mercuryConnected: false, noCompany: true, assistant: { state: "no-company" } }} />
    </StoryRoute>
  ),
};
