/**
 * Guards the real PostHog transport's kill-switch wiring: flags that have not
 * loaded yet are no answer at all, so the launch event queued before them is
 * kept and sent once the flag says on, instead of being dropped as if it said off.
 */
import {
  createPostHogTransport,
  createTelemetryService,
  DEFAULT_POSTHOG_HOST,
  REMOTE_KILL_SWITCH_FLAG,
  type LoadedFlags,
  type TelemetryConfig,
} from "./telemetry";

interface FakeClient {
  flagValue: boolean | string | undefined;
  loadFlags(loaded: LoadedFlags): void;
  capture: jest.Mock;
}

const mockClients: FakeClient[] = [];

jest.mock("posthog-react-native", () => ({
  __esModule: true,
  default: class {
    flagValue: boolean | string | undefined = undefined;
    private listener: ((loaded: LoadedFlags) => void) | undefined;
    capture = jest.fn();
    constructor() {
      mockClients.push(this as unknown as FakeClient);
    }
    onFeatureFlags(listener: (loaded: LoadedFlags) => void) {
      this.listener = listener;
      return () => undefined;
    }
    loadFlags(loaded: LoadedFlags) {
      this.listener?.(loaded);
    }
    getFeatureFlag() {
      return this.flagValue;
    }
    flush() {
      return Promise.resolve();
    }
  },
}));

const config: TelemetryConfig = {
  enabled: true,
  apiKey: "phc_test_key",
  host: DEFAULT_POSTHOG_HOST,
};

function latestClient(): FakeClient {
  const client = mockClients[mockClients.length - 1];
  if (!client) throw new Error("no PostHog client was created");
  return client;
}

beforeEach(() => {
  mockClients.length = 0;
});

describe("createPostHogTransport kill switch", () => {
  it("keeps the launch event until flags load, then sends it", async () => {
    const service = createTelemetryService(config, createPostHogTransport);
    await service.capture("app_session_started");
    const client = latestClient();
    expect(client.capture).not.toHaveBeenCalled();

    client.loadFlags({ variants: { [REMOTE_KILL_SWITCH_FLAG]: true }, errorsLoading: false });

    expect(client.capture).toHaveBeenCalledWith("app_session_started", undefined);
  });

  it("drops what was queued when the loaded flag is off", async () => {
    const service = createTelemetryService(config, createPostHogTransport);
    await service.capture("app_session_started");
    const client = latestClient();

    client.loadFlags({ variants: {}, errorsLoading: false });
    client.loadFlags({ variants: { [REMOTE_KILL_SWITCH_FLAG]: true }, errorsLoading: false });

    expect(client.capture).not.toHaveBeenCalled();
  });

  it("keeps waiting through a failed flag load", async () => {
    const service = createTelemetryService(config, createPostHogTransport);
    await service.capture("app_session_started");
    const client = latestClient();

    client.loadFlags({ variants: {}, errorsLoading: true });
    expect(client.capture).not.toHaveBeenCalled();
    client.loadFlags({ variants: { [REMOTE_KILL_SWITCH_FLAG]: true }, errorsLoading: false });

    expect(client.capture).toHaveBeenCalledWith("app_session_started", undefined);
  });
});
