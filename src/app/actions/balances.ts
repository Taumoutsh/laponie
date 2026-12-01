'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { date, fail, money, ok, optStr, str, type ActionState } from '@/lib/forms';
import { parseParty } from '@/lib/party';
import { accountToParty, computeBalances } from '@/lib/domain/balances';
import { loadEvent } from '@/lib/event-data';

function refresh() {
  revalidatePath('/', 'layout');
}

async function createRepayment(
  eventId: string,
  fromKey: string,
  toKey: string,
  cents: number,
  paidAt: Date,
  note: string | null,
  giftId: string | null = null,
) {
  const from = parseParty(fromKey);
  const to = parseParty(toKey);
  if (!from || !to) return 'Choisissez qui rembourse et qui est remboursé.';
  if (fromKey === toKey) return 'Le remboursement doit aller d’un compte à un autre.';
  if (!Number.isFinite(cents) || cents <= 0) return 'Montant invalide.';
  if (giftId) {
    const gift = await prisma.gift.findFirst({ where: { id: giftId, eventId }, select: { id: true } });
    if (!gift) return 'Ce cadeau n’appartient pas à l’événement.';
  }
  await prisma.repayment.create({
    data: {
      eventId,
      fromPersonId: from.personId,
      fromCoupleId: from.coupleId,
      toPersonId: to.personId,
      toCoupleId: to.coupleId,
      amountCents: cents,
      paidAt,
      note,
      giftId,
    },
  });
  return null;
}

/** Saisie libre d'un remboursement : toujours rattachée à un cadeau. */
export async function addRepayment(eventId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAuth();
  if (!optStr(fd, 'giftId')) return fail('Choisissez le cadeau remboursé.');
  const cents = money(fd, 'amount');
  const err = await createRepayment(
    eventId,
    str(fd, 'from'),
    str(fd, 'to'),
    cents == null ? Number.NaN : cents,
    date(fd, 'paidAt') ?? new Date(),
    optStr(fd, 'note'),
    optStr(fd, 'giftId'),
  );
  if (err) return fail(err);
  refresh();
  return ok();
}

/** « Remboursé » sur une ligne de dette : rembourse ce qui reste dû pour ce cadeau. */
export async function settleDebtLine(
  eventId: string,
  fromKey: string,
  toKey: string,
  giftId: string,
  cents: number,
): Promise<void> {
  await requireAuth();
  const err = await createRepayment(eventId, fromKey, toKey, cents, new Date(), null, giftId);
  if (err) throw new Error(err);
  refresh();
}

/** Remboursement partiel d'une ligne de dette (fiche cadeau). */
export async function settleDebtLinePartial(
  eventId: string,
  fromKey: string,
  toKey: string,
  giftId: string,
  maxCents: number,
  _prev: ActionState,
  fd: FormData,
): Promise<ActionState> {
  await requireAuth();
  const cents = money(fd, 'amount');
  if (cents == null || cents <= 0) return fail('Montant invalide.');
  if (cents > maxCents) return fail(`Il ne reste que ${(maxCents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € à rembourser.`);
  const err = await createRepayment(eventId, fromKey, toKey, cents, new Date(), optStr(fd, 'note'), giftId);
  if (err) return fail(err);
  refresh();
  return ok();
}


export async function deleteRepayment(eventId: string, repaymentId: string): Promise<void> {
  await requireAuth();
  await prisma.repayment.deleteMany({ where: { id: repaymentId, eventId } });
  refresh();
}

/**
 * « Tout rembourser » : solde tout ce que ce compte doit à ce créancier,
 * avec un remboursement par cadeau (montants recalculés au moment du clic).
 */
export async function settleAllToCreditor(eventId: string, debtor: string, creditor: string, sharedCouples: boolean): Promise<void> {
  await requireAuth();
  const { data, dir } = await loadEvent(eventId);
  const b = computeBalances(data, { sharedCouples }, dir);
  const todo = b.lines.filter((l) => l.debtor === debtor && l.creditor === creditor && l.remainingCents > 0);
  if (todo.length === 0) return;
  const from = accountToParty(debtor);
  const to = accountToParty(creditor);
  const paidAt = new Date();
  await prisma.$transaction(
    todo.map((l) =>
      prisma.repayment.create({
        data: {
          eventId,
          fromPersonId: from.personId,
          fromCoupleId: from.coupleId,
          toPersonId: to.personId,
          toCoupleId: to.coupleId,
          amountCents: l.remainingCents,
          paidAt,
          note: null,
          giftId: l.giftId,
        },
      }),
    ),
  );
  refresh();
}
