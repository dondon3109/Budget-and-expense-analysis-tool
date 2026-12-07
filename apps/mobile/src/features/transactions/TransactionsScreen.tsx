import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { router } from "expo-router";
import { useCallback, useDeferredValue, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useSessionSnapshot } from "@/auth/session-state";
import { useLocalTransactions, useLocalWorkspace } from "@/db/local-workspace-state";
import {
  transactionKindFilters,
  type LocalTransactionItem,
  type TransactionKindFilter,
} from "@/db/view-models";
import { useActiveWorkspace } from "@/features/family/active-workspace";
import { canChangeEntry } from "@/features/family/entry-access";
import { monthLabel, todayIso } from "@/features/calendar/event-form";
import { useSyncState } from "@/sync/sync-state";
import { telemetry } from "@/telemetry/telemetry";
import {
  BottomSheet,
  ConfirmationDialog,
  ErrorState,
  OfflineBanner,
  Skeleton,
} from "@/ui/components";
import { useZoptionTheme } from "@/ui/theme-provider";
import { radii, spacing, touchTarget, typography } from "@/ui/tokens";

import { SmsQuickPasteModal } from "./SmsQuickPasteModal";
import {
  categorySummary,
  groupTransactionsByDate,
  kindLabels,
  monthStartForDate,
  shiftMonthStart,
  summarizeTransactions,
  type CategorySummaryItem,
  type TransactionDateGroup,
} from "./transaction-list-view";
import { CategorySummaryRow, DateHeader, TotalsValue, TransactionItemRow } from "./TransactionRows";
import { CalendarMonthGrid } from "@/features/calendar/CalendarMonthGrid";
import { calendarCellsFromTransactions } from "./transaction-calendar-cells";
import { TransactionsEmptyView } from "./TransactionsEmptyView";
import { ViewSwitchReveal } from "./ViewSwitchReveal";
import { withTapSound } from "@/features/sounds/sound-effects";
import { openAddTransaction } from "./AddTransactionPicker";

// "all" spans every month, so it hides the month switcher; the other views read one month.
type ViewMode = "all" | "monthly" | "calendar" | "summary";

const viewTabs: Array<{ key: ViewMode; label: string }> = [
  { key: "all", label: "All" },
  { key: "monthly", label: "Monthly" },
  { key: "calendar", label: "Calendar" },
  { key: "summary", label: "Summary" },
];

const EMPTY_ITEMS: LocalTransactionItem[] = [];
const EMPTY_CALENDAR_CELLS = new Map<
  string,
  ReturnType<typeof calendarCellsFromTransactions> extends Map<string, infer V> ? V : never
>();
const transactionKeyExtractor = (item: LocalTransactionItem) => item.transaction.id;
const summaryKeyExtractor = (item: CategorySummaryItem) => item.key;

function HeaderIcon({
  icon,
  label,
  selected,
  onPress,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  const theme = useZoptionTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      android_ripple={{ color: "rgba(10, 117, 86, 0.12)", borderless: true }}
      hitSlop={4}
      onPress={withTapSound(onPress)}
      style={styles.iconButton}
    >
      <MaterialCommunityIcons
        accessibilityElementsHidden
        color={selected ? theme.colors.brand : theme.colors.text}
        name={icon}
        size={26}
      />
    </Pressable>
  );
}

export function TransactionsScreen() {
  const [month, setMonth] = useState(() => monthStartForDate(new Date()));
  const [search, setSearch] = useState("");
  const [searchVisible, setSearchVisible] = useState(false);
  const [kind, setKind] = useState<TransactionKindFilter>("all");
  const [view, setView] = useState<ViewMode>("all");
  const [viewDirection, setViewDirection] = useState<-1 | 0 | 1>(0);
  const [selectedDate, setSelectedDate] = useState(() => todayIso());
  const [smsQuickPasteVisible, setSmsQuickPasteVisible] = useState(false);
  const [netInfoVisible, setNetInfoVisible] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const { family, writable } = useActiveWorkspace();
  const me = useSessionSnapshot().subject;
  // The same family rule as the editor: a row this person may not change cannot be selected,
  // since the Worker refuses the delete and a viewer's refusal discards the family's copy.
  const canDelete = useCallback(
    (item: LocalTransactionItem): boolean => writable && canChangeEntry(family, me, item),
    [family, me, writable],
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search);
  const showAll = view === "all";
  const local = useLocalTransactions(deferredSearch, kind, showAll ? undefined : month);
  const workspace = useLocalWorkspace().workspace;
  const sync = useSyncState();
  const theme = useZoptionTheme();
  const filtering = search.trim().length > 0 || kind !== "all";

  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    sync.retry();
    local.retry();
    try {
      await new Promise((resolve) => setTimeout(resolve, 650));
    } finally {
      setRefreshing(false);
    }
  }, [local, sync]);

  const isRefreshing = refreshing || sync.status === "syncing";
  const refreshControl = (
    <RefreshControl
      colors={[String(theme.colors.brand)]}
      onRefresh={handleRefresh}
      progressBackgroundColor={String(theme.colors.surfaceRaised)}
      refreshing={isRefreshing}
      tintColor={String(theme.colors.brand)}
    />
  );

  const items = local.items ?? EMPTY_ITEMS;
  const totals = useMemo(() => summarizeTransactions(items), [items]);
  const dateGroups = useMemo(
    () => (view === "all" || view === "calendar" ? groupTransactionsByDate(items) : []),
    [items, view],
  );
  const dailySections = useMemo(
    () => (showAll ? dateGroups.map((group) => ({ ...group, data: group.items })) : []),
    [dateGroups, showAll],
  );
  const calendarCells = useMemo(
    () => (view === "calendar" ? calendarCellsFromTransactions(dateGroups) : EMPTY_CALENDAR_CELLS),
    [dateGroups, view],
  );
  // Derived so changing month never leaves a selection outside the visible month.
  const activeDate = selectedDate.startsWith(month.slice(0, 7)) ? selectedDate : month;
  const activeDayItems = useMemo(
    () =>
      view === "calendar"
        ? (dateGroups.find((group) => group.date === activeDate)?.items ?? EMPTY_ITEMS)
        : EMPTY_ITEMS,
    [dateGroups, activeDate, view],
  );
  const summaryItems = useMemo(
    () => (view === "summary" ? categorySummary(items) : []),
    [items, view],
  );
  const existingTransactions = useMemo(
    () =>
      smsQuickPasteVisible
        ? items.map((i) => ({
            id: i.transaction.id,
            date: i.transaction.date,
            amountMinor: i.transaction.amountMinor,
            description: i.transaction.description,
            notes: i.transaction.notes,
          }))
        : [],
    [items, smsQuickPasteVisible],
  );

  // Derived from the live list, so a row that left the month or filter never
  // inflates the count, and select mode ends when nothing selected is visible.
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(
    () => items.filter((i) => selectedIdSet.has(i.transaction.id) && canDelete(i)),
    [canDelete, items, selectedIdSet],
  );
  const selecting = selectedItems.length > 0;
  const toggleSelected = useCallback((id: string) => {
    setDeleteError(null);
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }, []);

  const renderDailyItem = useCallback(
    ({ item }: { item: LocalTransactionItem }) => (
      <TransactionItemRow
        item={item}
        onToggleSelect={canDelete(item) ? toggleSelected : undefined}
        selected={selectedIdSet.has(item.transaction.id)}
        selecting={selecting}
      />
    ),
    [canDelete, selectedIdSet, selecting, toggleSelected],
  );

  const renderMonthlyItem = useCallback(
    ({ item }: { item: LocalTransactionItem }) => (
      <TransactionItemRow
        item={item}
        onToggleSelect={canDelete(item) ? toggleSelected : undefined}
        selected={selectedIdSet.has(item.transaction.id)}
        selecting={selecting}
        showDate
      />
    ),
    [canDelete, selectedIdSet, selecting, toggleSelected],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: TransactionDateGroup }) => <DateHeader section={section} />,
    [],
  );

  const renderSummaryItem = useCallback(
    ({ item }: { item: CategorySummaryItem }) => <CategorySummaryRow item={item} />,
    [],
  );

  const deleteSelected = async () => {
    setConfirmDelete(false);
    if (!workspace || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    const deleted = new Set<string>();
    try {
      for (const { transaction } of selectedItems) {
        await workspace.transactionMutations.deleteTransaction(transaction.id);
        deleted.add(transaction.id);
        void telemetry.capture("transaction_deleted", {
          transaction_kind: transaction.kind === "transfer" ? "transfer" : "transaction",
        });
      }
    } catch (error) {
      // Rows after the failure stay selected so the user can retry.
      setDeleteError(
        error instanceof Error
          ? error.message
          : "The selected transactions could not be deleted from encrypted local storage.",
      );
    } finally {
      setSelectedIds((current) => current.filter((id) => !deleted.has(id)));
      setDeleting(false);
      if (deleted.size > 0) sync.retry();
    }
  };

  const switchView = (next: ViewMode) => {
    if (next === view) return;
    const order = viewTabs.map((tab) => tab.key);
    setViewDirection(order.indexOf(next) > order.indexOf(view) ? 1 : -1);
    setView(next);
  };

  const emptyState = (
    <TransactionsEmptyView
      filtering={filtering}
      kind={kind}
      month={showAll ? null : month}
      onGoToCurrentMonth={() => setMonth(monthStartForDate(new Date()))}
      onResetFilters={() => {
        setSearch("");
        setKind("all");
      }}
      search={search}
    />
  );

  const filterPanel = (
    <View style={[styles.filterPanel, { borderColor: theme.colors.border }]}>
      <View accessibilityLabel="Filter by transaction type" style={styles.chips}>
        {transactionKindFilters.map((filter) => {
          const selected = filter === kind;
          return (
            <Pressable
              key={filter}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={withTapSound(() => setKind(filter), "select")}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? theme.colors.brand : theme.colors.surface,
                  borderColor: selected ? theme.colors.brand : theme.colors.border,
                },
              ]}
            >
              <Text
                style={[
                  typography.label,
                  { color: selected ? theme.colors.onBrand : theme.colors.text },
                ]}
              >
                {kindLabels[filter]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={[styles.safe, { backgroundColor: theme.colors.canvas }]}
    >
      {selecting ? (
        <View style={styles.toolbar}>
          <View style={styles.toolbarSide}>
            <HeaderIcon
              icon="close"
              label="Cancel selection"
              onPress={() => {
                setSelectedIds([]);
                setDeleteError(null);
              }}
            />
          </View>
          <Text
            accessibilityLiveRegion="polite"
            numberOfLines={1}
            style={[styles.toolbarTitle, { color: theme.colors.text }]}
          >
            {selectedItems.length} selected
          </Text>
          <View style={[styles.toolbarSide, styles.toolbarRight]}>
            <HeaderIcon
              icon="trash-can-outline"
              label={`Delete ${selectedItems.length} selected`}
              onPress={() => setConfirmDelete(true)}
            />
          </View>
        </View>
      ) : (
        <View style={styles.toolbar}>
          <View style={styles.toolbarSide}>
            <HeaderIcon
              icon="magnify"
              label={searchVisible ? "Hide transaction search" : "Search transactions"}
              selected={searchVisible}
              onPress={() => setSearchVisible((visible) => !visible)}
            />
          </View>
          <Text numberOfLines={1} style={[styles.toolbarTitle, { color: theme.colors.text }]}>
            Transactions
          </Text>
          <View style={[styles.toolbarSide, styles.toolbarRight]}>
            <HeaderIcon
              icon="message-text-outline"
              label="Paste SMS notification"
              onPress={() => setSmsQuickPasteVisible(true)}
            />
            <HeaderIcon
              icon="tag-outline"
              label="Manage categories"
              onPress={() => router.push("/(app)/categories")}
            />
          </View>
        </View>
      )}

      {deleteError ? (
        <Text
          accessibilityRole="alert"
          style={[styles.deleteError, { color: theme.colors.danger }]}
        >
          {deleteError}
        </Text>
      ) : null}

      {searchVisible ? (
        <View style={styles.controlInset}>
          <View
            style={[
              styles.searchBox,
              { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
            ]}
          >
            <MaterialCommunityIcons
              accessibilityElementsHidden
              color={theme.colors.textMuted}
              name="magnify"
              size={20}
            />
            <TextInput
              accessibilityLabel="Search transactions"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              maxFontSizeMultiplier={1.2}
              onChangeText={setSearch}
              placeholder="Search description or category"
              placeholderTextColor={theme.colors.textMuted}
              style={[styles.searchInput, { color: theme.colors.text }]}
              value={search}
            />
            {search.length > 0 ? (
              <Pressable
                accessibilityLabel="Clear search"
                accessibilityRole="button"
                hitSlop={8}
                onPress={withTapSound(() => setSearch(""))}
              >
                <MaterialCommunityIcons
                  accessibilityElementsHidden
                  color={theme.colors.textMuted}
                  name="close-circle"
                  size={20}
                />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {showAll ? null : (
        <View style={styles.monthNav}>
          <HeaderIcon
            icon="chevron-left"
            label="Previous month"
            onPress={() => setMonth((value) => shiftMonthStart(value, -1))}
          />
          <Text
            accessibilityRole="header"
            style={[styles.monthTitle, { color: theme.colors.text }]}
          >
            {monthLabel(month)}
          </Text>
          <HeaderIcon
            icon="chevron-right"
            label="Next month"
            onPress={() => setMonth((value) => shiftMonthStart(value, 1))}
          />
        </View>
      )}

      <View
        accessibilityLabel="Transaction views"
        accessibilityRole="tablist"
        style={[styles.viewTabsContainer, { borderBottomColor: theme.colors.border }]}
      >
        {viewTabs.map((tab) => {
          const selected = tab.key === view;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={withTapSound(() => switchView(tab.key), "select")}
              style={[styles.viewTab, selected && { borderBottomColor: theme.colors.brand }]}
            >
              <Text
                style={[
                  typography.label,
                  {
                    color: selected ? theme.colors.text : theme.colors.textMuted,
                    fontWeight: selected ? "700" : "500",
                  },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        style={[
          styles.monthTotals,
          { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
        ]}
      >
        <View style={styles.monthTotalColumn}>
          <Text style={[typography.caption, { color: theme.colors.textMuted }]}>Income</Text>
          <TotalsValue totals={totals} field="incomeMinor" tone="income" />
        </View>
        <View style={styles.monthTotalColumn}>
          <Text style={[typography.caption, { color: theme.colors.textMuted }]}>Expenses</Text>
          <TotalsValue totals={totals} field="expenseMinor" tone="expense" />
        </View>
        <View style={styles.monthTotalColumn}>
          <View style={styles.monthTotalLabel}>
            <Text style={[typography.caption, { color: theme.colors.textMuted }]}>Net</Text>
            <Pressable
              accessibilityHint="Opens an explanation of how Net is calculated"
              accessibilityLabel="What is Net?"
              accessibilityRole="button"
              hitSlop={12}
              onPress={withTapSound(() => setNetInfoVisible(true))}
              style={styles.netInfoButton}
            >
              <MaterialCommunityIcons
                accessibilityElementsHidden
                color={theme.colors.textMuted}
                name="help-circle-outline"
                size={14}
              />
            </Pressable>
          </View>
          <TotalsValue totals={totals} field="netMinor" tone="default" />
        </View>
      </View>

      <OfflineBanner />
      <ViewSwitchReveal key={view} direction={viewDirection}>
        {local.error ? (
          <ErrorState message={local.error} onRetry={local.retry} title="Local data unavailable" />
        ) : local.items === null ? (
          <View accessibilityLabel="Loading transactions" style={styles.loading}>
            <Skeleton height={72} />
            <Skeleton height={72} />
            <Skeleton height={72} />
          </View>
        ) : showAll ? (
          <SectionList
            alwaysBounceVertical
            contentContainerStyle={[
              styles.listContent,
              dailySections.length === 0 && styles.emptyList,
            ]}
            sections={dailySections}
            keyExtractor={transactionKeyExtractor}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            windowSize={7}
            ListEmptyComponent={emptyState}
            ListHeaderComponent={filterPanel}
            refreshControl={refreshControl}
            renderItem={renderDailyItem}
            extraData={selectedIdSet}
            renderSectionHeader={renderSectionHeader}
            showsVerticalScrollIndicator={false}
            stickySectionHeadersEnabled
          />
        ) : view === "calendar" ? (
          <FlatList
            alwaysBounceVertical
            contentContainerStyle={styles.listContent}
            data={activeDayItems}
            extraData={selectedIdSet}
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            windowSize={7}
            keyExtractor={transactionKeyExtractor}
            ListHeaderComponent={
              <CalendarMonthGrid
                cells={calendarCells}
                month={month}
                onSelectDate={setSelectedDate}
                selectedDate={activeDate}
                today={todayIso()}
              />
            }
            refreshControl={refreshControl}
            renderItem={renderDailyItem}
            showsVerticalScrollIndicator={false}
          />
        ) : view === "summary" ? (
          <FlatList
            alwaysBounceVertical
            contentContainerStyle={[
              styles.listContent,
              summaryItems.length === 0 && styles.emptyList,
            ]}
            data={summaryItems}
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            windowSize={7}
            keyExtractor={summaryKeyExtractor}
            ListEmptyComponent={emptyState}
            ListHeaderComponent={filterPanel}
            refreshControl={refreshControl}
            renderItem={renderSummaryItem}
            showsVerticalScrollIndicator={false}
          />
        ) : (
          <FlatList
            alwaysBounceVertical
            contentContainerStyle={[styles.listContent, items.length === 0 && styles.emptyList]}
            data={items}
            initialNumToRender={16}
            maxToRenderPerBatch={12}
            windowSize={7}
            keyExtractor={transactionKeyExtractor}
            ListEmptyComponent={emptyState}
            ListHeaderComponent={filterPanel}
            refreshControl={refreshControl}
            extraData={selectedIdSet}
            renderItem={renderMonthlyItem}
            showsVerticalScrollIndicator={false}
          />
        )}
      </ViewSwitchReveal>

      {selecting ? null : (
        <View pointerEvents="box-none" style={styles.fabPosition}>
          <Pressable
            accessibilityLabel="Add transaction"
            accessibilityHint="Opens the new transaction form"
            accessibilityRole="button"
            android_ripple={{ color: "rgba(255, 255, 255, 0.22)", borderless: false, radius: 29 }}
            onPress={withTapSound(openAddTransaction)}
            style={[styles.fabButton, { backgroundColor: theme.colors.brand }]}
          >
            <MaterialCommunityIcons
              accessibilityElementsHidden
              color={theme.colors.onBrand}
              name="plus"
              size={32}
            />
          </Pressable>
        </View>
      )}

      <ConfirmationDialog
        confirmLabel="Delete"
        destructive
        message="These are removed from this device. Anything already synchronized is queued for deletion on the server. A transfer is deleted with both of its ledger entries."
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void deleteSelected()}
        title={
          selectedItems.length === 1
            ? "Delete transaction?"
            : `Delete ${selectedItems.length} transactions?`
        }
        visible={confirmDelete}
      />

      <BottomSheet
        visible={netInfoVisible}
        title="What is Net?"
        onDismiss={() => setNetInfoVisible(false)}
      >
        <View style={styles.netInfoBody}>
          <Text style={[typography.body, { color: theme.colors.text }]}>
            {showAll
              ? "Net is income minus expenses across every transaction recorded. It shows how much they changed your money, not how much you have."
              : `Net is income minus expenses for ${monthLabel(month)}. It shows how much this month changed your money, not how much you have.`}
          </Text>
          <Text style={[typography.body, { color: theme.colors.textMuted }]}>
            Total Balance on Home is a different figure. It adds up every transaction ever recorded
            on each account.
          </Text>
          <Text style={[typography.body, { color: theme.colors.textMuted }]}>
            A balance adjustment counts as income or an expense, so correcting an account moves Net
            even when no money changed hands.
          </Text>
        </View>
      </BottomSheet>

      <SmsQuickPasteModal
        existingTransactions={existingTransactions}
        visible={smsQuickPasteVisible}
        onDismiss={() => setSmsQuickPasteVisible(false)}
        onApply={(parsed) => {
          setSmsQuickPasteVisible(false);
          router.push({
            pathname: "/(app)/transaction",
            params: {
              amount: (parsed.amountMinor / 100).toFixed(2),
              description: parsed.payeeOrMerchant,
              date: parsed.date,
              kind: parsed.type,
              category: parsed.suggestedCategory,
              referenceNumber: parsed.referenceNumber ?? "",
              channel: parsed.channel,
              accountSuffix: parsed.accountSuffix ?? "",
              currency: parsed.currency,
            },
          });
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  toolbar: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.sm,
  },
  toolbarSide: { width: 96, flexDirection: "row", alignItems: "center" },
  toolbarRight: { justifyContent: "flex-end" },
  toolbarTitle: { ...typography.title, textAlign: "center", flexShrink: 1 },
  iconButton: {
    width: touchTarget,
    height: touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.round,
  },
  controlInset: { paddingHorizontal: spacing.md, paddingBottom: spacing.xs },
  searchBox: {
    minHeight: touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
  },
  searchInput: { flex: 1, minHeight: touchTarget, fontSize: 16 },
  monthNav: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.xs,
  },
  monthTitle: { ...typography.headline, textAlign: "center" },
  viewTabsContainer: {
    flexDirection: "row",
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  viewTab: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
    marginBottom: -StyleSheet.hairlineWidth,
  },
  monthTotals: {
    minHeight: 60,
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  monthTotalColumn: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingHorizontal: spacing.xxs,
  },
  monthTotalLabel: { flexDirection: "row", alignItems: "center", gap: spacing.xxs },
  netInfoButton: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.round,
  },
  netInfoBody: { gap: spacing.sm },
  deleteError: { ...typography.caption, paddingHorizontal: spacing.md, paddingBottom: spacing.xs },
  filterPanel: {
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    borderRadius: radii.round,
    borderWidth: 1,
  },
  loading: { gap: spacing.xs, padding: spacing.md },
  listContent: { paddingBottom: 96 },
  emptyList: { flexGrow: 1 },
  fabPosition: {
    position: "absolute",
    right: spacing.md,
    bottom: spacing.md,
    width: 58,
    height: 58,
    borderRadius: 29,
    elevation: 6,
    shadowColor: "#000000",
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fabButton: {
    width: 58,
    height: 58,
    borderRadius: 29,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
});
