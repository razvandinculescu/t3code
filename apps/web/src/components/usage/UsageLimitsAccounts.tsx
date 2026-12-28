import {
  collectLimitAccounts,
  type LimitAccount,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { cursorUsageWindowDetails, formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { TicketIcon } from "lucide-react";

import { barColor, PaceIcon } from "./UsageLimits";
import {
  AccountAvatar,
  AccountName,
  pickerInitials,
  PoolSegment,
  UsageLimitsPooled,
} from "./UsageLimitsPooled";

/** Keep account layout separate from upstream quota calculation and reset actions. */
export function UsageLimitsAccounts({
  presentations,
  now,
}: {
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  return (
    <UsageLimitsPooled
      presentations={presentations}
      now={now}
      renderAccounts={(accounts) => (
        <AccountCards accounts={accounts} presentations={presentations} now={now} />
      )}
    />
  );
}

function AccountCards({
  accounts,
  presentations,
  now,
}: {
  readonly accounts: readonly LimitAccount[];
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div className="@container">
      <div className="columns-1 gap-4 @min-[42rem]:columns-2">
        {accounts.map((account) => {
          const pool = collectLimitPools([account], now)[0];
          if (!pool) return null;
          const credits = account.limits.resetCredits?.availableCount ?? 0;
          return (
            <section
              key={account.key}
              className="mb-4 min-w-0 break-inside-avoid overflow-hidden rounded-xl border border-border/70 bg-card/30"
            >
              <header className="flex min-w-0 items-center gap-3 border-b border-border/50 px-5 py-4">
                <AccountAvatar
                  account={account}
                  badgeText={pickerInitials(account, presentations)}
                  className="size-6 shrink-0"
                />
                <h2 className="min-w-0 flex-1 break-words text-sm font-semibold text-foreground">
                  <AccountName account={account} />
                </h2>
                {credits > 0 ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <TicketIcon className="size-3.5" aria-hidden />
                    <span>
                      {gt`${plural({ count: credits }, { one: part`${{ count: credits }} reset`, other: part`${{ count: credits }} resets` })}`}
                    </span>
                  </span>
                ) : null}
              </header>
              <div className="divide-y divide-border/40 px-5">
                {displayLimitWindows(pool).map((window) => {
                  const member = window.members[0]!;
                  const reset = window.resets[0];
                  const resetsIn = formatResetsIn(member.window, now, m);
                  const details =
                    pool.driver === "cursor"
                      ? cursorUsageWindowDetails(window.id, pool, m)
                      : undefined;
                  return (
                    <div key={`${window.kind}:${window.id}`} className="space-y-2.5 py-4">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 text-sm text-foreground/85">
                          {details?.label ?? window.label}
                        </span>
                        <span className="flex shrink-0 items-baseline gap-1.5">
                          <span className="text-xl font-semibold tabular-nums text-foreground">
                            {window.remainingPercent}%
                          </span>
                          <span className="text-xs text-muted-foreground">
                            <T>left</T>
                          </span>
                        </span>
                      </div>
                      <div className="grid grid-cols-1">
                        <PoolSegment
                          account={account}
                          window={member.window}
                          reset={reset}
                          refillPercent={member.refillPercent}
                          color={barColor(account.driver)}
                          now={now}
                          index={1}
                          showAccountName={false}
                          compact
                        />
                      </div>
                      <div className="flex min-h-4 items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="tabular-nums">
                          {resetsIn ?? gt`Reset time not reported`}
                        </span>
                        {window.pace ? <PaceIcon pace={window.pace} /> : null}
                      </div>
                      {details?.description ? (
                        <p className="text-xs text-muted-foreground">{details.description}</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
