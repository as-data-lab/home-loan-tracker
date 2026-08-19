HOME LOAN TRACKER — iPHONE PWA v2
=================================

FILES IN THIS ZIP ARE SAFE TO HOST
----------------------------------
This public ZIP contains only the app code and generic assets.
It contains NO personal loan balance, offset balance, interest history or account details.

DO NOT upload your separate file:
  home-loan-starter-private.json

iPHONE INSTALL
--------------
1. Put the contents of this PUBLIC ZIP on an HTTPS static website.
2. Open that website in Safari on iPhone.
3. Share > Add to Home Screen.
4. If prompted, enable Open as Web App, then Add.
5. Launch Home Loan from the Home Screen.
6. Create your local PIN.
7. Go to Loan > Import private starter data and choose home-loan-starter-private.json.
8. Export an encrypted backup from Security and keep it somewhere safe.

The app shell is cached for offline use after the first successful load.

SECURITY MODEL
--------------
- No cloud database.
- No bank credentials or bank API.
- No analytics or third-party JavaScript.
- Financial data is stored only in the installed web app/browser storage.
- Live data is encrypted with AES-GCM-256.
- PIN-derived encryption key uses PBKDF2-SHA256.
- PIN is not stored.
- Auto-lock after 5 minutes.
- Encrypted backup import/export.
- Personal starter data is deliberately kept OUTSIDE the public host bundle.

LIMITATIONS
-----------
A PWA is still web software. It cannot protect you from malware, a compromised
unlocked iPhone, someone who knows the PIN, or loss of browser website data.
Keep iPhone passcode/Face ID enabled and retain an encrypted backup.

CALCULATION MODEL
-----------------
v2 models interest daily on:
    max(loan balance - offset balance, 0)

and accumulates interest until the monthly repayment date.
The offset is treated as constant in projections unless you change it.
Actual lender transaction timing and posting can differ, so projections are estimates.
