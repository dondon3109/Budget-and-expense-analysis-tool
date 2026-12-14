import { useEffect } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { useAuth } from "../auth/AuthProvider";
import { AboutSettings } from "../components/account/AboutSettings";
import { BillingSettings } from "../components/account/BillingSettings";
import { CurrencySettings } from "../components/account/CurrencySettings";
import { DangerZoneSettings } from "../components/account/DangerZoneSettings";
import { DataPortabilitySettings } from "../components/account/DataPortabilitySettings";
import { EmailSettings } from "../components/account/EmailSettings";
import { HelpAndContactSettings } from "../components/account/HelpAndContactSettings";
import { PasswordSettings } from "../components/account/PasswordSettings";
import { GoalSettings } from "../components/account/GoalSettings";
import { MonthlyReportSettings } from "../components/account/MonthlyReportSettings";
import { ProfileSettings } from "../components/account/ProfileSettings";
import { SoundAndMotionSettings } from "../components/account/SoundAndMotionSettings";
import { VoiceLanguageSettings } from "../components/account/VoiceLanguageSettings";
import { AppShell } from "../components/layout/AppShell";
import { CustomerReviewSettings } from "../components/reviews/CustomerReviewSettings";
import { SharedLinksSettings } from "../components/sharing/SharedLinksSettings";
import { userWorkspace } from "../lib/workspace";
import "./SettingsPage.css";
// Each section's rules used to sit in SettingsPage.css in this order, so they load right after it.
import "../components/account/ProfileSettings.css";
import "../components/account/PasswordSettings.css";
import "../components/account/EmailSettings.css";
import "../components/account/HelpAndContactSettings.css";
import "../components/account/DangerZoneSettings.css";
import "../components/account/DataPortabilitySettings.css";
import "../components/account/VoiceLanguageSettings.css";

const SETTINGS_SECTION_BY_HASH: Record<string, string> = {
  "#profile-settings": "profile-settings",
  "#plan-and-billing": "plan-and-billing",
  "#customer-review": "customer-review",
  "#help-and-contact": "help-and-contact",
  "#help": "help",
  "#contact": "contact",
  "#data-portability": "data-portability",
  "#shared-links": "shared-links",
  "#workspace-currency": "workspace-currency",
  "#primary-goal": "primary-goal",
  "#monthly-report": "monthly-report",
  "#voice-language": "voice-language",
  "#voice-settings": "voice-language",
  "#about": "about",
};

export function SettingsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const currentEmail = user?.email ?? "";
  const hasPasswordIdentity = user?.identities
    ? user.identities.some((identity) => identity.provider === "email")
    : Boolean(currentEmail);

  useEffect(() => {
    const sectionId = SETTINGS_SECTION_BY_HASH[location.hash];
    if (!sectionId) return;

    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById(sectionId);
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
      section?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash]);

  const emailConfirmationProcessed = searchParams.get("emailChange") === "confirmed";

  return (
    <AppShell>
      <div className="dashboard-page settings-page">
        <header className="dashboard-header">
          <div className="dashboard-heading">
            <p className="eyebrow">Your account</p>
            <h1>Account Settings</h1>
          </div>
        </header>

        {emailConfirmationProcessed && (
          <div className="settings-notice" role="status">
            <strong>Confirmation link processed.</strong>
            <span>
              Your current account email is shown below. If it has not changed yet, complete the
              confirmation sent to the other address.
            </span>
          </div>
        )}

        <div className="settings-sections">
          <ProfileSettings />

          <EmailSettings />

          <PasswordSettings hasPasswordIdentity={hasPasswordIdentity} />

          <VoiceLanguageSettings />

          <SoundAndMotionSettings />

          {user && <CurrencySettings workspace={userWorkspace(user)} />}

          {user && <GoalSettings workspace={userWorkspace(user)} />}

          {user && <MonthlyReportSettings workspace={userWorkspace(user)} />}

          {user && <CustomerReviewSettings workspace={userWorkspace(user)} />}

          {user && <BillingSettings user={user} />}

          <HelpAndContactSettings />

          <AboutSettings />

          {user && <SharedLinksSettings workspace={userWorkspace(user)} />}

          <DataPortabilitySettings />

          <DangerZoneSettings hasPasswordIdentity={hasPasswordIdentity} />
        </div>
      </div>
    </AppShell>
  );
}
