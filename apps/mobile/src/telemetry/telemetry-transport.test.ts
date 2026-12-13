/**
 * Guards the real PostHog transport's kill-switch wiring: flags that have not
 * loaded yet are no answer at all, so the launch event queued before them is
 * kept and sent once the flag says on, instead of being dropped as if it said off.
 */
import type PostHog from "posthog-react-native";
import {
  createTelemetryService,
  DEFAULT_POSTHOG_HOST,
  postHogClientTransport,
  REMOTE_KILL_SWITCH_FLAG,
  type LoadedFlags,
  type TelemetryConfig,
} from "./telemetry";

class FakeClient {
  flagValue: boolean | string | undefined = undefined;
  private listener: ((loaded: LoadedFlags) => void) | undefined;
  capture = jest.fn();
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
}

const config: TelemetryConfig = {
  enabled: true,
  apiKey: "phc_test_key",
  host: DEFAULT_POSTHOG_HOST,
};

function serviceWith(client: FakeClient) {
  return createTelemetryService(config, () =>
    Promise.resolve(postHogClientTransport(client as unknown as PostHog)),
  );
}

describe("PostHog transport kill switch", () => {
  it("keeps the launch event until flags load, then sends it", async () => {
    const client = new FakeClient();
    const service = serviceWith(client);
    await service.capture("app_session_started");
    expect(client.capture).not.toHaveBeenCalled();

    client.loadFlags({ variants: { [REMOTE_KILL_SWITCH_FLAG]: true }, errorsLoading: false });

    expect(client.capture).toHaveBeenCalledWith("app_session_started", undefined);
  });

  it("drops what was queued when the loaded flag is off", async () => {
    const client = new FakeClient();
    const service = serviceWith(client);
    await service.capture("app_session_started");

    client.loadFlags({ variants: {}, errorsLoading: false });
    client.loadFlags({ variants: { [REMOTE_KILL_SWITCH_FLAG]: true }, errorsLoading: false });

    expect(client.capture).not.toHaveBeenCalled();
  });

  it("keeps waiting through a failed flag load", async () => {
    const client = new FakeClient();
    const service = serviceWith(client);
    await service.capture("app_session_started");

    client.loadFlags({ variants: {}, errorsLoading: true });
    expect(client.capture).not.toHaveBeenCalled();
    client.loadFlags({ variants: { [REMOTE_KILL_SWITCH_FLAG]: true }, errorsLoading: false });

    expect(client.capture).toHaveBeenCalledWith("app_session_started", undefined);
  });
});
