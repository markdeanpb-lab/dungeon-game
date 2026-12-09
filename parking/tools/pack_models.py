"""Pack the GLB models the game uses into JSON (base64) so they can be served where .glb isn't allowed.
Run from parking/: python3 tools/pack_models.py"""
import base64, json
ROLES = ['suv', 'suv_luxury', 'hatch', 'sedan', 'sports', 'van', 'delivery_van', 'pickup', 'taxi', 'police', 'bin_lorry', 'ambulance', 'fire_engine', 'cone', 'wheelie_bin']
for r in ROLES:
    b = open(f'assets/models/{r}.glb', 'rb').read()
    json.dump({'role': r, 'format': 'glb-base64', 'glb': base64.b64encode(b).decode()}, open(f'assets/models-json/{r}.json', 'w'))
