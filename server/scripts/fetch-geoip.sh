#!/bin/sh
# Downloads the free DB-IP "IP to Country Lite" database (CC BY 4.0, https://db-ip.com)
# used to show the country of each login in «الجلسات». Lookups stay on our server.
# Never fails the build: without the file, sessions simply show no location.
set -u
mkdir -p data
for month in "$(date +%Y-%m)" "$(date -d '-1 month' +%Y-%m 2>/dev/null || date -v-1m +%Y-%m)"; do
  if curl -fsSL --max-time 120 "https://download.db-ip.com/free/dbip-country-lite-${month}.mmdb.gz" | gunzip > data/geoip.mmdb.tmp \
     && [ -s data/geoip.mmdb.tmp ]; then
    mv data/geoip.mmdb.tmp data/geoip.mmdb
    echo "GeoIP database ${month} ready"
    exit 0
  fi
done
rm -f data/geoip.mmdb.tmp
echo "GeoIP database not downloaded; sessions will show no location" >&2
exit 0
