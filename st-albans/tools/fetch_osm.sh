#!/bin/bash
# lon -0.370..-0.300 step 0.01 ; lat 51.735..51.770 step 0.007
for i in 0 1 2 3 4 5 6; do
 for j in 0 1 2 3 4; do
  lo=$(python3 -c "print(round(-0.370+$i*0.01,4))"); hi=$(python3 -c "print(round(-0.370+($i+1)*0.01,4))")
  la=$(python3 -c "print(round(51.735+$j*0.007,4))"); lb=$(python3 -c "print(round(51.735+($j+1)*0.007,4))")
  f="tile_${i}_${j}.osm"
  [ -s "$f" ] && continue
  for t in 1 2 3; do
   code=$(curl -s -A "city-sim-builder/1.0" -o "$f" -w "%{http_code}" "https://api.openstreetmap.org/api/0.6/map?bbox=$lo,$la,$hi,$lb")
   echo "$f $code $(stat -c %s $f)"
   [ "$code" = "200" ] && break
   rm -f "$f"; sleep 5
  done
  sleep 1
 done
done
