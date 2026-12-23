"""Track a point on the product and save it for <TrackedCallout>. Needs: pip install opencv-python numpy
python3 scripts/track.py VIDEO --start 7.5 --end 9.4 --x 0.27 --y 0.28 --out src/tracks/name.json"""
import argparse, json, sys
import cv2, numpy as np
a = argparse.ArgumentParser(); a.add_argument("video"); a.add_argument("--start", type=float, required=True); a.add_argument("--end", type=float, required=True)
a.add_argument("--x", type=float, required=True); a.add_argument("--y", type=float, required=True); a.add_argument("--radius", type=float, default=0.12); a.add_argument("--out", required=True); a = a.parse_args()
cap = cv2.VideoCapture(a.video); fps = cap.get(cv2.CAP_PROP_FPS); f0, f1 = round(a.start * fps), round(a.end * fps)
frames = []; i = 0
while i <= f1:
    ok, im = cap.read()
    if not ok: sys.exit("video is shorter than --end")
    if i >= f0: frames.append(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY))
    i += 1
H, W = frames[0].shape; p = np.array([a.x * W, a.y * H]); pts = [p.copy()]; weak = 0; r = a.radius * W
lk = dict(winSize=(31, 31), maxLevel=4)
for prev, cur in zip(frames, frames[1:]):
    mask = np.zeros_like(prev); cv2.circle(mask, tuple(int(v) for v in p), int(r), 255, -1)
    q = cv2.goodFeaturesToTrack(prev, 120, 0.01, 5, mask=mask); M = None
    if q is not None and len(q) >= 6:
        n, s1, _ = cv2.calcOpticalFlowPyrLK(prev, cur, q, None, **lk); b, s2, _ = cv2.calcOpticalFlowPyrLK(cur, prev, n, None, **lk)
        good = (s1[:, 0] == 1) & (s2[:, 0] == 1) & (np.linalg.norm((b - q)[:, 0], axis=1) < 1.0)   # forward-backward check
        if good.sum() >= 6: M, _ = cv2.estimateAffinePartial2D(q[good], n[good], ransacReprojThreshold=2)
    if M is None: weak += 1; pts.append(p.copy()); continue
    p = M[:, :2] @ p + M[:, 2]; pts.append(p.copy())
P = np.array(pts); k = np.array([1, 2, 3, 2, 1]) / 9; P = np.stack([np.convolve(np.pad(P[:, c], 2, mode="edge"), k, "valid") for c in range(2)], 1)
json.dump({"startFrame": f0, "points": [{"x": round(float(x / W), 4), "y": round(float(y / H), 4)} for x, y in P]}, open(a.out, "w"))
print(f"{len(P)} frames, {weak} weak; start {P[0]/[W,H]} end {P[-1]/[W,H]}")
