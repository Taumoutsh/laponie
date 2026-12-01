import Link from 'next/link';
import { loadEvent } from '@/lib/event-data';
import { accountLabel, accountToParty, computeBalances, type AccountKey, type DebtLine } from '@/lib/domain/balances';
import { centsToInput, formatEUR } from '@/lib/domain/money';
import { shortDate } from '@/lib/ui';
import { addRepayment, deleteRepayment, settleAllToCreditor, settleDebtLine, settleDebtLinePartial } from '@/app/actions/balances';
import { partyKey } from '@/lib/party';
import { ActionForm, SubmitButton } from '@/components/ActionForm';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Page } from '@/components/Page';
import { Empty, Notice, PageHeader, Section, StatCard } from '@/components/ui';
import { Icon } from '@/components/icons';

export const metadata = { title: 'Balances' };

export default async function BalancesPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ shared?: string; de?: string; a?: string; tout?: string }>;
}) {
  const { eventId } = await params;
  const sp = await searchParams;
  const sharedCouples = sp.shared !== '0';
  const showAll = sp.tout === '1';
  const { event, data, dir } = await loadEvent(eventId);
  const b = computeBalances(data, { sharedCouples }, dir);
  const maxAbs = Math.max(1, ...b.accounts.map((a) => Math.abs(a.netCents)));
  const giftName = new Map(data.gifts.map((g) => [g.id, g.name]));
  const label = (k: AccountKey) => accountLabel(dir, k);
  const byLabel = (x: string, y: string) => label(x).localeCompare(label(y), 'fr');
  const zero = b.accounts.filter((a) => a.netCents === 0);
  const nonZero = b.accounts.filter((a) => a.netCents !== 0);
  const openLines = b.lines.filter((l) => l.remainingCents > 0);

  // Comptes proposés pour une saisie libre
  const accountKeys = new Set<string>();
  for (const p of data.participants) {
    const c = dir.coupleOf(p.personId);
    accountKeys.add(sharedCouples && c?.sharedAccount ? 'c:' + c.id : 'p:' + p.personId);
  }
  const accountOptions = [...accountKeys].map((k) => ({ key: k, label: label(k) })).sort((x, y) => x.label.localeCompare(y.label, 'fr'));

  // Cadeaux pour lesquels il reste quelque chose à rembourser (formulaire)
  const owedByGift = new Map<string, number>();
  for (const l of openLines) owedByGift.set(l.giftId, (owedByGift.get(l.giftId) ?? 0) + l.remainingCents);
  const giftOptions = data.gifts
    .filter((g) => owedByGift.has(g.id))
    .map((g) => ({ id: g.id, label: `${g.name} (reste ${formatEUR(owedByGift.get(g.id)!)})` }))
    .sort((x, y) => x.label.localeCompare(y.label, 'fr'));

  const from = (l: DebtLine) => partyKey(accountToParty(l.debtor));
  const to = (l: DebtLine) => partyKey(accountToParty(l.creditor));

  // Filtres : qui doit (de), à qui (a), remboursés visibles (tout). Une clé qui n'existe plus est ignorée.
  const debtorKeys = [...new Set(b.lines.map((l) => l.debtor))].sort(byLabel);
  const creditorKeys = [...new Set(b.lines.map((l) => l.creditor))].sort(byLabel);
  const debtorFilter = sp.de && debtorKeys.includes(sp.de) ? sp.de : '';
  const creditorFilter = sp.a && creditorKeys.includes(sp.a) ? sp.a : '';
  const shownLines = b.lines.filter(
    (l) =>
      (showAll || l.remainingCents > 0) &&
      (!debtorFilter || l.debtor === debtorFilter) &&
      (!creditorFilter || l.creditor === creditorFilter),
  );
  const shownRemaining = shownLines.reduce((acc, l) => acc + l.remainingCents, 0);

  // Regroupement : qui doit → à qui → une ligne par participation
  const groups = [...new Set(shownLines.map((l) => l.debtor))].sort(byLabel).map((debtor) => {
    const mine = shownLines.filter((l) => l.debtor === debtor);
    const creditors = [...new Set(mine.map((l) => l.creditor))].sort(byLabel).map((creditor) => {
      const lines = mine.filter((l) => l.creditor === creditor);
      return {
        creditor,
        lines,
        remaining: lines.reduce((acc, l) => acc + l.remainingCents, 0),
        open: lines.filter((l) => l.remainingCents > 0).length,
      };
    });
    return { debtor, creditors, remaining: creditors.reduce((acc, c) => acc + c.remaining, 0) };
  });

  const href = (patch: { shared?: boolean; de?: string; a?: string; tout?: boolean }) => {
    const p = new URLSearchParams();
    const shared = patch.shared ?? sharedCouples;
    if (!shared) p.set('shared', '0');
    // Les comptes changent avec « compte commun » : les filtres de personnes ne sont alors pas gardés.
    const keepPeople = patch.shared === undefined;
    const de = patch.de ?? (keepPeople ? debtorFilter : '');
    const a = patch.a ?? (keepPeople ? creditorFilter : '');
    if (de) p.set('de', de);
    if (a) p.set('a', a);
    if (patch.tout ?? showAll) p.set('tout', '1');
    const str = p.toString();
    return `${str ? `?${str}` : '?'}#dettes`;
  };
  const checkbox = (on: boolean, text: string, link: string) => (
    <Link href={link} scroll={false} className="tag h-8 gap-2 bg-soft px-3 text-[13px] text-ink hover:bg-line2">
      <span className={`flex h-4 w-4 items-center justify-center rounded ${on ? 'bg-pine text-white' : 'border border-[#B9B8B3] bg-white'}`}>
        {on ? <Icon name="check" size={11} strokeWidth={3} /> : null}
      </span>
      {text}
      <span className="sr-only">{on ? ' (activé)' : ' (désactivé)'}</span>
    </Link>
  );
  const picker = (name: string, keys: string[], current: string, field: 'de' | 'a') => (
    <details key={field + current} className="relative">
      <summary className="btn h-8 cursor-pointer list-none text-[13px] [&::-webkit-details-marker]:hidden">
        <span className="text-muted">{name} :</span>
        <span className="max-w-[160px] truncate font-medium">{current ? label(current) : 'tous'}</span>
        <Icon name="chevronDown" size={12} strokeWidth={2.2} />
      </summary>
      <div className="absolute left-0 z-20 mt-1 max-h-72 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-[0_8px_24px_rgba(15,15,15,.12)]">
        {['', ...keys].map((k) => (
          <Link
            key={k || 'all'}
            href={href({ [field]: k })}
            scroll={false}
            aria-current={current === k ? 'true' : undefined}
            className={`flex min-h-9 items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-[13px] hover:bg-line2 ${current === k ? 'font-semibold' : ''}`}
          >
            {k ? label(k) : 'Tous'}
            {current === k ? <Icon name="check" size={14} className="shrink-0 text-pine" /> : null}
          </Link>
        ))}
      </div>
    </details>
  );

  return (
    <Page crumbs={[{ href: `/events/${eventId}`, label: event.name }, { label: 'Balances' }]}>
      <PageHeader
        title="Balances"
        subtitle="Chaque participation à un cadeau avancé par quelqu’un d’autre se rembourse à celui qui a avancé, cadeau par cadeau."
      />

      <div className="-mt-2 mb-5 flex flex-wrap gap-2">
        {checkbox(sharedCouples, 'Couples en compte commun', href({ shared: !sharedCouples }).replace('#dettes', ''))}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3">
        <StatCard label="Avances" value={<span className="text-credit-text">{formatEUR(b.totalAdvancedCents)}</span>} hint={`sur ${data.gifts.filter((g) => g.advances.length).length} cadeau(x)`} />
        <StatCard label="Déjà remboursé" value={<span className="text-[#1F6B45]">{formatEUR(b.totalRepaidCents)}</span>} hint={`${data.repayments.length} remboursement(s) enregistré(s)`} />
        <StatCard
          label="Reste à rembourser"
          value={<span className="text-debt-text">{formatEUR(b.owedCents)}</span>}
          hint={openLines.length ? `${openLines.length} participation(s) en attente` : 'Tout est remboursé'}
        />
      </div>

      {b.uncovered.length > 0 ? (
        <Notice tone="warn" className="mt-4">
          Avances non couvertes par des participations :{' '}
          {b.uncovered.map((u, i) => (
            <span key={u.giftId}>
              {i ? ', ' : ''}
              <Link href={`/events/${eventId}/gifts/${u.giftId}`} className="underline">
                {giftName.get(u.giftId)}
              </Link>{' '}
              ({formatEUR(u.cents)})
            </span>
          ))}
          . Cette part reste à la charge du payeur tant qu’aucune participation ne la couvre.
        </Notice>
      ) : null}

      {b.unmatched.length > 0 ? (
        <Notice tone="warn" className="mt-4">
          Ces remboursements ne correspondent à aucune participation restante (sans doute notés avec l’ancien mode simplifié) :{' '}
          {b.unmatched.map((t, i) => (
            <span key={t.from + t.to}>
              {i ? ' ; ' : ''}
              {label(t.from)} → {label(t.to)} {formatEUR(t.amountCents)}
            </span>
          ))}
          . Annulez-les dans « Remboursements enregistrés », puis notez les remboursements cadeau par cadeau ci-dessous.
        </Notice>
      ) : null}

      {b.lines.length === 0 ? (
        <div className="mt-8">
          <Empty icon="scale" title="Aucune avance pour l’instant">
            Quand quelqu’un paie un cadeau pour les autres, notez une avance sur la fiche du cadeau : les dettes de chacun apparaîtront ici.
          </Empty>
        </div>
      ) : (
        <Section className="mt-9" title="Remboursements à faire" count={`${openLines.length} · ${formatEUR(b.owedCents)}`}>
          <div id="dettes" className="-mt-1 mb-4 flex scroll-mt-20 flex-wrap items-center gap-2">
            {picker('Qui doit', debtorKeys, debtorFilter, 'de')}
            {picker('À qui', creditorKeys, creditorFilter, 'a')}
            {checkbox(showAll, 'Afficher aussi les remboursés', href({ tout: !showAll }))}
            {debtorFilter || creditorFilter ? (
              <Link href={href({ de: '', a: '' })} scroll={false} className="text-xs font-medium text-pine hover:underline">
                Réinitialiser
              </Link>
            ) : null}
            {debtorFilter || creditorFilter ? (
              <span className="text-xs text-muted tabular sm:ml-auto">reste {formatEUR(shownRemaining)}</span>
            ) : null}
          </div>

          {groups.length === 0 ? (
            openLines.length === 0 ? (
              <Notice tone="ok">Tout est remboursé.</Notice>
            ) : (
              <p className="text-[13px] text-muted">Rien à rembourser entre ces comptes.</p>
            )
          ) : (
            <div className="flex flex-col gap-6">
              {groups.map((g) => (
                <div key={g.debtor}>
                  <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
                    <h3 className="text-[15px] font-semibold">{label(g.debtor)}</h3>
                    <span className="text-xs text-muted tabular">{g.remaining ? `doit encore ${formatEUR(g.remaining)}` : 'a tout remboursé'}</span>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {g.creditors.map((c) => (
                      <div key={c.creditor} className="card overflow-hidden">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-line2 bg-soft px-3.5 py-2.5">
                          <Icon name="arrowRight" size={15} className="text-muted" label="doit à" />
                          <span className="min-w-0 font-semibold text-credit-text">{label(c.creditor)}</span>
                          <span className="text-xs text-muted">
                            {c.lines.length} cadeau{c.lines.length > 1 ? 'x' : ''}
                          </span>
                          <span className="ml-auto font-bold tabular">{formatEUR(c.remaining)}</span>
                          {c.remaining > 0 ? (
                            <form action={settleAllToCreditor.bind(null, eventId, g.debtor, c.creditor, sharedCouples)}>
                              <ConfirmButton
                                message={`Noter que ${label(g.debtor)} a remboursé ${formatEUR(c.remaining)} à ${label(c.creditor)} ? Un remboursement sera enregistré pour chacun des ${c.open} cadeau(x).`}
                                className="btn-primary h-8 px-3"
                              >
                                <Icon name="check" size={14} strokeWidth={2.6} />
                                Tout rembourser
                              </ConfirmButton>
                            </form>
                          ) : null}
                        </div>
                        <ul>
                          {c.lines.map((l) => (
                            <li key={l.giftId} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line2 px-3.5 py-2.5 first:border-0">
                              <div className="min-w-[150px] flex-1">
                                <Link href={`/events/${eventId}/gifts/${l.giftId}`} className="font-medium hover:underline">
                                  {giftName.get(l.giftId)}
                                </Link>
                                <div className="text-xs text-muted tabular">
                                  Participation {formatEUR(l.amountCents)}
                                  {l.repaidCents && l.remainingCents ? ` · ${formatEUR(l.repaidCents)} déjà remboursés` : ''}
                                </div>
                              </div>
                              {l.remainingCents === 0 ? (
                                <span className="tag bg-[#E3F1E9] text-[#1F6B45]">
                                  <Icon name="check" size={12} strokeWidth={2.6} />
                                  Remboursé
                                </span>
                              ) : (
                                <>
                                  <span className="font-semibold tabular">{formatEUR(l.remainingCents)}</span>
                                  <form action={settleDebtLine.bind(null, eventId, from(l), to(l), l.giftId, l.remainingCents)}>
                                    <ConfirmButton
                                      message={`Noter que ${label(l.debtor)} a remboursé ${formatEUR(l.remainingCents)} à ${label(l.creditor)} pour « ${giftName.get(l.giftId)} » ?`}
                                      className="btn h-8 px-2.5 text-[13px]"
                                    >
                                      <Icon name="check" size={13} strokeWidth={2.4} />
                                      Remboursé
                                    </ConfirmButton>
                                  </form>
                                  <details className="[&[open]]:basis-full">
                                    <summary className="btn-ghost h-8 cursor-pointer list-none text-[13px] [&::-webkit-details-marker]:hidden">Partiel…</summary>
                                    <ActionForm
                                      action={settleDebtLinePartial.bind(null, eventId, from(l), to(l), l.giftId, l.remainingCents)}
                                      resetOnSuccess
                                      className="mt-2 flex items-end gap-2"
                                    >
                                      <div className="flex flex-col gap-1">
                                        <label htmlFor={`part-${l.debtor}-${l.creditor}-${l.giftId}`} className="text-xs text-muted">
                                          Montant remboursé
                                        </label>
                                        <input
                                          id={`part-${l.debtor}-${l.creditor}-${l.giftId}`}
                                          name="amount"
                                          inputMode="decimal"
                                          placeholder={centsToInput(l.remainingCents)}
                                          className="input h-8 w-28 text-right tabular"
                                          required
                                        />
                                      </div>
                                      <SubmitButton className="btn h-8">OK</SubmitButton>
                                    </ActionForm>
                                  </details>
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      )}

      <div className="mt-9 grid grid-cols-1 items-start gap-7 lg:grid-cols-2">
        {b.accounts.length ? (
          <Section title="Solde par compte">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-debt-text">← doit de l’argent</span>
              <span className="text-credit-text">on lui doit →</span>
            </div>
            <ul className="mt-2.5 flex flex-col gap-3">
              {nonZero.map((a) => (
                <li key={a.key}>
                  <div className="flex items-baseline gap-1.5 text-[13px]">
                    {a.isCouple ? <Icon name="rings" size={12} strokeWidth={2} className="text-couple" label="couple" /> : null}
                    <span className="font-semibold">{a.label}</span>
                    <span className={`ml-auto font-bold tabular ${a.netCents > 0 ? 'text-credit-text' : 'text-debt-text'}`}>{formatEUR(a.netCents, { sign: true })}</span>
                  </div>
                  <div className="mt-1 grid h-3 grid-cols-2">
                    <div className="flex justify-end border-r border-[#B9B8B3]">
                      {a.netCents < 0 ? <div className="rounded-l bg-debt" style={{ width: `${(-a.netCents / maxAbs) * 100}%` }} /> : null}
                    </div>
                    <div className="flex">
                      {a.netCents > 0 ? <div className="rounded-r bg-credit" style={{ width: `${(a.netCents / maxAbs) * 100}%` }} /> : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {zero.length ? <p className="mt-3.5 text-xs text-muted">À 0 € : {zero.map((a) => a.label).join(', ')}.</p> : null}
          </Section>
        ) : null}

        <Section title="Enregistrer un remboursement" count="saisie libre">
          {giftOptions.length === 0 ? (
            <p className="text-[13px] text-muted">Aucun remboursement attendu pour l’instant.</p>
          ) : (
            <ActionForm action={addRepayment.bind(null, eventId)} resetOnSuccess className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="rp-from" className="label">
                  Qui rembourse
                </label>
                <select id="rp-from" name="from" className="input" defaultValue="" required>
                  <option value="" disabled>
                    Choisir…
                  </option>
                  {accountOptions.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="rp-to" className="label">
                  À qui
                </label>
                <select id="rp-to" name="to" className="input" defaultValue="" required>
                  <option value="" disabled>
                    Choisir…
                  </option>
                  {accountOptions.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="rp-amount" className="label">
                  Montant
                </label>
                <input id="rp-amount" name="amount" inputMode="decimal" className="input text-right tabular" required />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="rp-date" className="label">
                  Date
                </label>
                <input id="rp-date" name="paidAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className="input" />
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label htmlFor="rp-gift" className="label">
                  Pour quel cadeau
                </label>
                <select id="rp-gift" name="giftId" className="input" defaultValue="" required>
                  <option value="" disabled>
                    Choisir…
                  </option>
                  {giftOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label htmlFor="rp-note" className="label">
                  Note
                </label>
                <input id="rp-note" name="note" className="input" placeholder="virement, espèces…" />
              </div>
              <div className="sm:col-span-2">
                <SubmitButton>Enregistrer</SubmitButton>
              </div>
            </ActionForm>
          )}
        </Section>
      </div>

      <div className="mt-9">
        <Section title="Remboursements enregistrés" count={data.repayments.length}>
          {data.repayments.length === 0 ? (
            <p className="text-[13px] text-muted">Aucun remboursement enregistré.</p>
          ) : (
            <ul className="flex flex-col">
              {[...data.repayments].reverse().map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line2 py-2.5 last:border-0">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E3F1E9] text-[#1F6B45]">
                    <Icon name="check" size={14} strokeWidth={2.6} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="font-semibold">{dir.partyName(r.from, true)}</b> a remboursé <b className="font-semibold">{dir.partyName(r.to, true)}</b>
                    <span className="block text-xs text-muted">
                      {shortDate(r.paidAt)}
                      {r.giftId && giftName.has(r.giftId) ? ` · pour ${giftName.get(r.giftId)}` : ''}
                      {r.note ? ` · ${r.note}` : ''}
                    </span>
                  </span>
                  <span className="font-bold text-[#1F6B45] tabular">{formatEUR(r.amountCents)}</span>
                  <form action={deleteRepayment.bind(null, eventId, r.id)}>
                    <ConfirmButton message="Annuler ce remboursement ?" className="btn-ghost h-7">
                      Annuler
                    </ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </Section>

      </div>
    </Page>
  );
}
