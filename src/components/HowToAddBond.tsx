import { useI18n } from '../lib/localization';
import { Card } from './ui';

export function HowToAddBond({ compact = false }: { compact?: boolean }) {
  const { tr } = useI18n();
  return (
    <Card className={`wbo-guide ${compact ? 'is-compact' : ''}`}>
      <div className="wbo-card-title">{tr('How to add a bond')}</div>
      <p className="wbo-muted">
        {tr(
          'Bonds are securities. Do not use “Add New Asset” (Property, Vehicle, Collectible…) — that dialog is for alternative assets. Use an investment account and a BUY activity instead.',
        )}
      </p>
      <ol className="wbo-guide-steps">
        <li>
          <strong>{tr('1. Create an investment account')}</strong>
          <p>
            {tr(
              'Settings → Accounts → Add account. Account type: Securities. Currency: PLN. Tracking mode: Transactions (so purchase dates and lots are recorded).',
            )}
          </p>
        </li>
        <li>
          <strong>{tr('2. Create the security')}</strong>
          <p>
            {tr(
              'Settings → Securities → Add Security. If the symbol is not found, enter it manually: Symbol EDO0536, Name “EDO 2036”, Type Bond, Currency PLN, pricing Manual. Save.',
            )}
          </p>
        </li>
        <li>
          <strong>{tr('3. Record the purchase')}</strong>
          <p>
            {tr(
              'Activities → Add Activity → BUY. Pick the account and the actual purchase date, the bond symbol, quantity = number of bonds, unit price = 100 PLN per bond (99.90 PLN with the exchange price), currency PLN, fee 0.',
            )}
          </p>
        </li>
        <li>
          <strong>{tr('4. Open the addon portfolio')}</strong>
          <p>
            {tr(
              'Portfolio → Refresh portfolio. The addon recognises symbols like EDO1236, COI1130, TOS0929 or IZ0831 and values the position from the purchase date.',
            )}
          </p>
        </li>
      </ol>
      <ul className="wbo-guide-notes">
        <li>
          {tr(
            'Quantity is the number of bonds, not PLN. Nominal is 100 PLN for retail bonds and 1000 PLN for IZ.',
          )}
        </li>
        <li>
          {tr(
            'Enter the price per bond in PLN (100 for a new retail issue). Do not enter 0.98 for 98% — the addon and Wealthfolio both value quantity × price.',
          )}
        </li>
        <li>
          {tr(
            'A holdings-mode account can only store a snapshot; without a purchase date the addon starts interest at the snapshot date, so Transactions mode is recommended.',
          )}
        </li>
        <li>
          {tr(
            "To include the bond value in Wealthfolio's own totals, press Write valuations to Wealthfolio on the Portfolio tab.",
          )}
        </li>
      </ul>
    </Card>
  );
}
