# Heat Receipts

Free, private proof that your NYC apartment is too cold.

New York City logged about 250,000 heat complaints between July 2024 and June 2025, more than double the 2016 number ([City Limits](https://citylimits.org/no-heat-complaints-in-nyc-apartments-hit-new-highs-last-year-heres-how-to-get-help/)). To prove a violation, tenants are told to keep a handwritten log of temperatures and times. The official tool is still a [printable PDF](https://www.nyc.gov/assets/mayorspeu/downloads/pdf/heat-and-hot-water-log.pdf). Heat Receipts turns that paper form into an app that runs on your phone.

![Heat Receipts thermometer view](docs/thermometer.png)

## What it does

- **Log a reading in seconds.** Snap a photo of the thermometer and the app reads the temperature and takes the date and time from the photo. You can also just type it. Text reading runs on your phone with [Tesseract.js](https://github.com/naptha/tesseract.js), and when it isn't sure it suggests a number instead of filling it in.
- **Fills in the outside temperature** from official [National Weather Service](https://www.weather.gov/) observations at the nearest NYC station (Central Park, LaGuardia, JFK, or Newark). Readings older than the NWS feed's 7 days fall back to [Open-Meteo](https://open-meteo.com/) estimates. Every value is labeled with its source.
- **Flags violations of NYC heat law.** From October 1 to May 31, it must be at least 68°F inside from 6 AM to 10 PM when it is below 55°F outside, and at least 62°F inside from 10 PM to 6 AM.
- **Prints a dated, signable log** with photos and the time each reading was logged, ready for 311, HPD, or housing court.
- **Tracks what happened next.** Mark each problem as told to the landlord, reported to 311, inspected, or fixed, at any time.
- **Writes the complaint for you.** It drafts a 311 message or a letter to your landlord from your readings.
- **Shows it at a glance.** An interactive 3D thermometer (built with [three.js](https://threejs.org)) shows your latest inside temperature next to the outside temperature and where each came from. Spin it with a finger; tap it to see the legal minimum ring and a row of recent readings. Red means too cold.
- **°F or °C.** Shows Fahrenheit by default, with a one-tap switch to Celsius. Every temperature is labeled with its unit.
- **Private by design.** Readings and photos stay on your device and nothing is uploaded. You can back up to a file and restore it.
- **Installs like an app** and works offline.

## Run it

It's a static site with no build step. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server
```

## Disclaimer

This tool is not legal advice. For help, call 311 or see the city's [heat and hot water page](https://www.nyc.gov/site/hpd/services-and-information/heat-and-hot-water-information.page).
