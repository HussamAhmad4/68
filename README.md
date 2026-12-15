# 68°

Named for 68°F, the lowest temperature an NYC landlord can let an apartment drop to during the day in heat season when it is below 55°F outside. (Formerly Heat Receipts.)

Free, private proof that your NYC apartment is too cold.

New York City logged about 250,000 heat complaints between July 2024 and June 2025, more than double the 2016 number ([City Limits](https://citylimits.org/no-heat-complaints-in-nyc-apartments-hit-new-highs-last-year-heres-how-to-get-help/)). To prove a violation, tenants are told to keep a handwritten log of temperatures and times. The official tool is still a [printable PDF](https://www.nyc.gov/assets/mayorspeu/downloads/pdf/heat-and-hot-water-log.pdf). Heat Receipts turns that paper form into an app that runs on your phone.

<table>
  <tr>
    <td align="center"><img src="docs/mobile.png" width="220" alt="Tenant home screen on a small iPhone"><br><sub>Tenant view</sub></td>
    <td align="center"><img src="docs/thermometer.png" width="220" alt="3D thermometer with legal minimum and recent readings"><br><sub>Tap the thermometer</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/landlord-view.png" width="220" alt="Landlord's view-only page"><br><sub>Landlord's shared view</sub></td>
    <td align="center"><img src="docs/landlord-reply.png" width="220" alt="Landlord reply options"><br><sub>Landlord replies</sub></td>
  </tr>
</table>

## What it does

- **Log a reading in seconds.** Snap a photo of the thermometer and the app reads the temperature and takes the date and time from the photo. You can also just type it. Text reading runs on your phone with [Tesseract.js](https://github.com/naptha/tesseract.js), and when it isn't sure it suggests a number instead of filling it in.
- **Fills in the outside temperature** from official [National Weather Service](https://www.weather.gov/) observations at the nearest NYC station (Central Park, LaGuardia, JFK, or Newark). Readings older than the NWS feed's 7 days fall back to [Open-Meteo](https://open-meteo.com/) estimates. Every value is labeled with its source.
- **Flags violations of NYC heat law.** From October 1 to May 31, it must be at least 68°F inside from 6 AM to 10 PM when it is below 55°F outside, and at least 62°F inside from 10 PM to 6 AM.
- **Prints a dated, signable log** with photos and the time each reading was logged, ready for 311, HPD, or housing court.
- **Tracks what happened next.** Mark each problem as told to the landlord, reported to 311, inspected, or fixed, at any time.
- **Writes the complaint for you.** It drafts a 311 message or a letter to your landlord from your readings.
- **Shows it at a glance.** An interactive 3D thermometer (built with [three.js](https://threejs.org)) shows your latest inside temperature next to the outside temperature and where each came from. Spin it with a finger, tap it to log a new reading in a slide-up panel, or open the legal minimum ring and a row of recent readings. Red means too cold.
- **Logs the problem, not just the number.** One-tap buttons for cold radiators, no heat, only some rooms warm, drafts, banging pipes, and leaks. They show up in the printout, spreadsheet, complaint letter, and shared link.
- **Share with your landlord.** Send a link that opens your log in view-only mode with the 3D thermometer. The landlord can reply that a repair is on the way, that the heat is fixed, or that they'd like to inspect. The log travels inside the link, so nothing is uploaded.
- **Built for phones.** Big buttons in thumb reach, no sideways scrolling, and it works on the smallest iPhones.
- **°F or °C.** Shows Fahrenheit by default, with a one-tap switch to Celsius. Every temperature is labeled with its unit.
- **Private by design.** Readings and photos stay on your device and nothing is uploaded, unless you choose to share a link. You can back up to a file and restore it.
- **Installs like an app** and works offline.

## Accounts (tenants and landlords)

With accounts turned on, tenants and landlords can sign up:

- **Tenants** say whether they live in an apartment building or a private home, add their address and apartment or room number, and can link to their landlord with an invite code. Their heat log is saved to their account (with the server's time stamped on each entry) and syncs across phones. They choose whether their landlord can see it.
- **Landlords** add buildings or homes, get a short invite code for each to give their tenants, and see a dashboard of tenants and the problems they report.

<img src="docs/landlord-dashboard.png" width="300" alt="Landlord dashboard with a reported problem"> <img src="docs/tenant-signup.png" width="300" alt="Tenant sign up">

Accounts use [Supabase](https://supabase.com) (free plan). To turn them on:

1. Create a Supabase project.
2. In its SQL Editor, paste and run [`supabase/setup.sql`](supabase/setup.sql). It makes the tables and the privacy rules (each tenant sees only their own log; each landlord sees only their own buildings and the tenants who linked and chose to share).
3. In Authentication → URL Configuration, set the Site URL to where the app is hosted.
4. Put the project URL and the anon public key in [`config.js`](config.js). Never put the service_role key there.

Without step 4 the app works as before, saved only on the phone.

## Run it

It's a static site with no build step. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server
```

## Disclaimer

This tool is not legal advice. For help, call 311 or see the city's [heat and hot water page](https://www.nyc.gov/site/hpd/services-and-information/heat-and-hot-water-information.page).
