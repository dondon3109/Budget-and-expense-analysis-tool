import type React from "react";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatMinorAmount,
  parseAmountToMinor,
  parseSmsNotification,
  type AccountRecord,
  type CategoryRecord,
  type Currency,
  type TransactionListItem,
} from "@zoption/shared";

import { captureFunnelEvent } from "../../analytics/funnel";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useRootLock } from "../../hooks/useRootLock";
import "./SmsQuickPasteModal.css";

export interface ParsedSmsTransaction {
  /** Amount as typed, parsed with parseAmountToMinor. Empty when the alert had none. */
  amount: string;
  type: "expense" | "income" | "transfer";
  merchant?: string;
  account?: string;
  date?: string;
  rawText: string;
  suggestedCategory?: string;
  referenceNumber?: string;
  channel?: string;
  currency?: Currency;
}

export interface SmsQuickPasteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (transaction: ParsedSmsTransaction) => void;
  initialText?: string;
  categories?: CategoryRecord[];
  accounts?: AccountRecord[];
  existingTransactions?: TransactionListItem[];
}

export function parseSmsText(text: string): ParsedSmsTransaction {
  const clean = text.trim();
  if (!clean) {
    return {
      amount: "",
      type: "expense",
      merchant: undefined,
      account: undefined,
      date: new Date().toISOString().split("T")[0] ?? "",
      rawText: text,
    };
  }

  const result = parseSmsNotification(clean);
  if (!result) {
    return {
      amount: "",
      type: "expense",
      merchant: undefined,
      account: undefined,
      date: new Date().toISOString().split("T")[0] ?? "",
      rawText: text,
    };
  }

  return {
    amount: formatMinorAmount(result.amountMinor),
    type: result.type,
    merchant: result.payeeOrMerchant,
    account: result.accountSuffix,
    date: result.date,
    rawText: text,
    suggestedCategory: result.suggestedCategory,
    referenceNumber: result.referenceNumber,
    channel: result.channel,
    currency: result.currency,
  };
}

type SmsQuickPasteDialogProps = Omit<SmsQuickPasteModalProps, "isOpen">;

const SmsQuickPasteDialog: React.FC<SmsQuickPasteDialogProps> = ({
  onClose,
  onApply,
  initialText = "",
  existingTransactions,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [smsText, setSmsText] = useState(initialText);
  const [parsedData, setParsedData] = useState<ParsedSmsTransaction>(() =>
    parseSmsText(initialText),
  );

  useRootLock(true);

  const handleKeyDown = useFocusTrap(dialogRef, {
    initialFocusRef: textareaRef,
    onEscape: onClose,
  });

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value;
    setSmsText(text);
    setParsedData(parseSmsText(text));
  };

  const handlePasteClipboard = async () => {
    if (navigator?.clipboard?.readText) {
      try {
        const text = await navigator.clipboard.readText();
        setSmsText(text);
        setParsedData(parseSmsText(text));
      } catch {
        // Clipboard read permission denied or unavailable
      }
    }
  };

  const handleClear = () => {
    setSmsText("");
    setParsedData(parseSmsText(""));
  };

  const handleFieldChange = (field: keyof ParsedSmsTransaction, value: string | undefined) => {
    setParsedData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    captureFunnelEvent("sms_paste_applied", {});
    onApply(parsedData);
    onClose();
  };

  const duplicateWarning = useMemo(() => {
    if (!existingTransactions?.length) return null;
    let minor: number;
    try {
      minor = Math.abs(parseAmountToMinor(parsedData.amount));
    } catch {
      return null;
    }
    if (minor === 0) return null;
    return existingTransactions.find((tx) => {
      if (parsedData.referenceNumber && tx.notes?.includes(parsedData.referenceNumber)) {
        return true;
      }
      return (
        tx.date === parsedData.date &&
        Math.abs(tx.amountMinor) === minor &&
        Boolean(parsedData.merchant) &&
        (tx.description.toLowerCase().includes((parsedData.merchant ?? "").toLowerCase()) ||
          (parsedData.merchant ?? "").toLowerCase().includes(tx.description.toLowerCase()))
      );
    });
  }, [parsedData, existingTransactions]);

  // Portalled so the inert application root from useRootLock does not disable the dialog.
  return createPortal(
    <div className="sms-modal-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="sms-modal-container"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sms-modal-title"
        onKeyDown={handleKeyDown}
      >
        <div className="sms-modal-header">
          <h2 id="sms-modal-title" className="sms-modal-title">
            Quick Paste from SMS / Alert
          </h2>
          <button
            type="button"
            className="sms-modal-close-btn"
            onClick={onClose}
            aria-label="Close"
          >
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="sms-modal-body">
            <div className="sms-input-group">
              <label htmlFor="sms-textarea-input" className="sms-label">
                Paste SMS or Notification Text
              </label>
              <div className="sms-textarea-wrapper">
                <textarea
                  ref={textareaRef}
                  id="sms-textarea-input"
                  className="sms-textarea"
                  value={smsText}
                  onChange={handleTextChange}
                  placeholder="e.g. Your card ending in 4321 was charged $42.50 at Target on 2026-09-02."
                  rows={4}
                />
              </div>
              <div className="sms-paste-tools">
                <button type="button" className="sms-tool-btn" onClick={handlePasteClipboard}>
                  Paste from Clipboard
                </button>
                <button type="button" className="sms-tool-btn" onClick={handleClear}>
                  Clear
                </button>
              </div>
            </div>

            {duplicateWarning && (
              <div className="sms-duplicate-alert" role="alert">
                <strong>Possible duplicate:</strong> A transaction matching this amount and date was
                already recorded ({duplicateWarning.description} on {duplicateWarning.date}).
              </div>
            )}

            <div className="sms-preview-section">
              <div className="sms-preview-header">
                <h3 className="sms-preview-title">Extracted Details</h3>
                <span className={`sms-badge-type sms-badge-${parsedData.type || "expense"}`}>
                  {parsedData.type}
                </span>
              </div>

              <div className="sms-grid">
                <div className="sms-input-group">
                  <label htmlFor="sms-amount" className="sms-label">
                    Amount
                  </label>
                  <input
                    id="sms-amount"
                    inputMode="decimal"
                    className="sms-form-input"
                    value={parsedData.amount}
                    onChange={(e) => handleFieldChange("amount", e.target.value)}
                    placeholder="0.00"
                    required
                  />
                </div>

                <div className="sms-input-group">
                  <label htmlFor="sms-type" className="sms-label">
                    Type
                  </label>
                  <select
                    id="sms-type"
                    className="sms-select"
                    value={parsedData.type}
                    onChange={(e) => handleFieldChange("type", e.target.value)}
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="transfer">Transfer</option>
                  </select>
                </div>

                <div className="sms-input-group sms-grid-full">
                  <label htmlFor="sms-merchant" className="sms-label">
                    Merchant / Description
                  </label>
                  <input
                    id="sms-merchant"
                    type="text"
                    className="sms-form-input"
                    value={parsedData.merchant ?? ""}
                    onChange={(e) => handleFieldChange("merchant", e.target.value)}
                    placeholder="e.g. Target, Uber, Salary"
                  />
                </div>

                <div className="sms-input-group">
                  <label htmlFor="sms-account" className="sms-label">
                    Account / Card
                  </label>
                  <input
                    id="sms-account"
                    type="text"
                    className="sms-form-input"
                    value={parsedData.account ?? ""}
                    onChange={(e) => handleFieldChange("account", e.target.value)}
                    placeholder="*1234"
                  />
                </div>

                <div className="sms-input-group">
                  <label htmlFor="sms-date" className="sms-label">
                    Date
                  </label>
                  <input
                    id="sms-date"
                    type="date"
                    className="sms-form-input"
                    value={parsedData.date ?? ""}
                    onChange={(e) => handleFieldChange("date", e.target.value)}
                  />
                </div>

                {parsedData.referenceNumber ? (
                  <div className="sms-input-group">
                    <label htmlFor="sms-ref" className="sms-label">
                      Reference No.
                    </label>
                    <input
                      id="sms-ref"
                      type="text"
                      className="sms-form-input"
                      value={parsedData.referenceNumber}
                      readOnly
                    />
                  </div>
                ) : null}

                {parsedData.suggestedCategory ? (
                  <div className="sms-input-group">
                    <label className="sms-label">Suggested Category</label>
                    <div className="sms-badge-category">{parsedData.suggestedCategory}</div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="sms-modal-footer">
            <button type="button" className="sms-btn-cancel" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="sms-btn-apply"
              disabled={parsedData.amount.trim() === ""}
            >
              Apply Transaction
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
};

/**
 * Mounts the dialog only while open so the focus trap activates on every open and the draft
 * text is fresh each time.
 */
export const SmsQuickPasteModal: React.FC<SmsQuickPasteModalProps> = ({ isOpen, ...props }) =>
  isOpen ? <SmsQuickPasteDialog {...props} /> : null;

export default SmsQuickPasteModal;
