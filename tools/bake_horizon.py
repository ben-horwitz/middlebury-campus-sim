#!/usr/bin/env python3
"""The country around the campus out to 60 km (Green Mountains, Adirondacks), as a polar height grid: data/<name>-horizon.json.

  python3 tools/bake_horizon.py --name middlebury

Heights are metres above the campus centre from AWS Terrain Tiles (USGS and others), lowered for the earth's curve.
"""
import argparse, io, json, math, os, subprocess
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--name', required=True); a = ap.parse_args()
    with open(os.path.join(ROOT, 'data', a.name + '.json')) as f: lat0, lon0 = json.load(f)['center']
    R = np.concatenate([[700], np.geomspace(820, 60000, 71)]); az = np.arange(480) * 2 * np.pi / 480
    r, t = np.meshgrid(R, az, indexing='ij'); x, z = r * np.sin(t), -r * np.cos(t)
    def tilexy(x, z, zoom):
        lon = lon0 + x / (111320 * math.cos(math.radians(lat0))); lat = np.radians(lat0 - z / 110574); n = 2 ** zoom
        return (lon + 180) / 360 * n, (1 - np.arcsinh(np.tan(lat)) / np.pi) / 2 * n
    def sample(x, z, zoom):
        u, v = tilexy(np.asarray(x, float), np.asarray(z, float), zoom); u0, v0 = int(u.min()) , int(v.min()); nu, nv = int(u.max()) - u0 + 1, int(v.max()) - v0 + 1
        big = np.zeros((nv * 256, nu * 256), 'f4')
        def get(k):
            i, j = k % nu, k // nu
            b = subprocess.run(['curl', '-sSf', '--retry', '3', '-m', '40', f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{u0 + i}/{v0 + j}.png'], capture_output=True, check=True).stdout
            p = np.asarray(Image.open(io.BytesIO(b)).convert('RGB'), 'f4'); big[j * 256:j * 256 + 256, i * 256:i * 256 + 256] = p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768
        with ThreadPoolExecutor(8) as ex: list(ex.map(get, range(nu * nv)))
        return map_coordinates(big, [(v - v0) * 256 - .5, (u - u0) * 256 - .5], order=1, mode='nearest')
    zero = float(sample([0.0, 1.0], [0.0, 1.0], 13)[0]); near = R < 6500
    h = np.concatenate([sample(x[near], z[near], 13), sample(x[~near], z[~near], 10)]) - zero - r * r / (2 * 6371000 * 1.16)
    out = {'r': [round(float(v)) for v in R], 'n': len(az), 'h': np.round(h).astype(int).ravel().tolist(), 'credit': 'Distant terrain: AWS Terrain Tiles (USGS)'}
    path = os.path.join(ROOT, 'data', a.name + '-horizon.json')
    with open(path, 'w') as f: json.dump(out, f, separators=(',', ':'))
    e = h[R > 8000].max(0); print('highest east', e[60:180].max(), 'west', e[300:420].max(), os.path.getsize(path) // 1024, 'KB')


if __name__ == '__main__': main()
