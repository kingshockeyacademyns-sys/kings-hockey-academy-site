<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>Payments | Kings Hockey Academy</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="styles.css?v=account-nav-1">
  <link rel="stylesheet" href="admin-nav.css?v=3">
  <link rel="stylesheet" href="admin-accounts.css?v=group4-accounts-2">
</head>
<body class="admin-page admin-accounts-page">
  <header class="site-header"><div class="wrap brand-wrap"><a class="brand" href="index.html" aria-label="Kings Hockey Academy home"><span class="brand-mark"><img src="assets/kha-logo.png" alt="Kings Hockey Academy logo"></span></a></div></header>
  <div class="menu-bar"><nav class="main-nav wrap" aria-label="Main navigation"><a href="index.html">Home</a><a href="about.html">About</a><div class="nav-dropdown"><a href="teams.html">Teams</a><button class="nav-dropdown-toggle" type="button" aria-label="Show Teams subpages" aria-expanded="false"><span aria-hidden="true">⌄</span></button><div class="nav-submenu"><a href="teams/nova-scotia-kings.html">Nova Scotia Kings</a><a href="teams/nova-scotia-vipers.html">Nova Scotia Vipers</a><a href="teams/quebec-predators.html">Quebec Predators</a><a href="teams/montreal-sentinels.html">Montreal Sentinels</a></div></div><a class="nav-register" href="registration.html">Registration</a><a class="nav-account-link" data-account-nav href="parent-account.html"><span data-account-status>Login</span><span class="nav-account-identity" data-account-identity hidden></span></a></nav></div>
  <div class="alert error admin-message" data-payment-message hidden role="status"></div>
  <header class="admin-head">
    <a class="brand" href="admin-dashboard.html"><span class="crest">K</span><span>KINGS <small>ADMINISTRATION</small></span></a>
    <div class="admin-top-actions">
      <a class="admin-top-link" data-admin-nav="dashboard" href="admin-dashboard.html">DASHBOARD</a>
      <div class="admin-program-dropdown" data-admin-program-dropdown><a class="admin-top-link admin-program-link" data-admin-nav="programs" href="admin-program-dashboard.html">PROGRAMS</a><button class="admin-program-toggle" type="button" aria-label="Show Programs subpages" aria-expanded="false">⌄</button><div class="admin-program-submenu"></div></div>
      <div class="admin-team-dropdown" data-admin-team-dropdown><a class="admin-top-link" data-admin-nav="teams" href="admin-teams.html">TEAMS</a><button class="admin-team-toggle" type="button" aria-label="Show Teams subpages" aria-expanded="false">⌄</button><div class="admin-team-submenu"></div></div>
      <a class="admin-top-link" data-admin-nav="schedules" href="admin-team-schedule.html">TEAM SCHEDULES</a>
      <button class="admin-logout" data-admin-logout type="button">Sign out</button>
    </div>
  </header>
  <main class="admin-main account-admin-main" hidden>
    <p class="eyebrow red">PROGRAM WORKSPACE</p>
    <h1>PAYMENT<br><em>TRACKER</em></h1>
    <p data-payment-admin-email></p>
    <p class="account-admin-note">Program amounts due are set from the registration and program price. Record e-transfer, cash, and cheque payments. Parent reports remain pending until you confirm receipt.</p>
    <div class="account-stats" data-payment-stats aria-label="Payment totals">
      <article><strong data-stat-due>—</strong><span>AMOUNT DUE</span></article>
      <article><strong data-stat-confirmed>—</strong><span>CONFIRMED PAYMENTS</span></article>
      <article><strong data-stat-balance>—</strong><span>REMAINING BALANCE</span></article>
    </div>
    <div class="alert" data-payment-feedback hidden role="status"></div>
    <section aria-labelledby="payment-list-heading">
      <div class="account-admin-section-heading"><div><p class="eyebrow red">REGISTRATION LEDGER</p><h2 id="payment-list-heading">APPROVED REGISTRATIONS</h2><span><strong data-stat-reports>—</strong> reports to review</span></div><div><button class="button button-light" data-payment-export type="button">EXPORT CSV</button> <button class="button button-light" data-payment-refresh type="button">REFRESH</button></div></div>
      <div data-payment-list><p>Loading registrations…</p></div>
    </section>
    <p class="admin-privacy">Only confirmed payments reduce a family’s balance. Check e-transfer receipts, cash, or cheques before confirming.</p>
  </main>
  <script src="supabase-config.js"></script>
  <script src="js/navigation.js?v=central-nav-1"></script>
  <script src="js/site.js?v=account-nav-1"></script>
  <script src="js/admin-nav.js?v=program-dashboard-nav-3"></script>
  <script type="module" src="js/admin-payments.js?v=program-price-1"></script>
</body>
</html>

