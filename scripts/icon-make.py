# Erzeugt das App-Symbol als SVG. Aufruf: python3 scripts/icon-make.py <Zielordner>
# Danach die SVGs in 1024×1024 PNGs umwandeln (z. B. im Browser oder mit rsvg-convert).
import math, sys
# Fairloop-Icon: F in der linken Schleife einer liegenden Acht, Verlauf Türkis → Blau → Lila
C1, C2, R, W = (362, 512), (662, 512), 150, 50

def cubic(p0, p1, p2, p3, t):
    def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    a, b, c = lerp(p0, p1, t), lerp(p1, p2, t), lerp(p2, p3, t)
    d, e = lerp(a, b, t), lerp(b, c, t)
    return lerp(d, e, t), (p0, a, d, lerp(d, e, t)), (lerp(d, e, t), e, c, p3)

def split(p, t0, t1):
    _, left, right = cubic(*p, t1)
    seg = left
    _, l2, r2 = cubic(*seg, t0 / t1)
    return r2

def f(pt): return f"{pt[0]:.1f} {pt[1]:.1f}"

top2, bot2 = (C2[0], C2[1] - R), (C2[0], C2[1] + R)
top1, bot1 = (C1[0], C1[1] - R), (C1[0], C1[1] + R)
stemX = 352
# Weg A: F-Stamm hinunter, Bogen nach rechts, Diagonale hoch zur rechten Schleife, rechts herum
start = (stemX + 46, bot1[1])
diagA = (start, (start[0] + 75, bot1[1]), (C2[0] - 125, top2[1]), top2)
pathA = (f"M {stemX} 448 L {stemX} {bot1[1]-46} Q {stemX} {bot1[1]} {f(start)} "
         f"C {f(diagA[1])} {f(diagA[2])} {f(diagA[3])} A {R} {R} 0 1 1 {f(bot2)}")
# Weg B: von unten rechts zurück Richtung Mitte – mit Lücke an der Kreuzung – dann linke Schleife
diagB = (bot2, (C2[0] - 125, bot2[1]), (C1[0] + 125, top1[1]), top1)
b1 = split(diagB, 0.0001, 0.39)
b2 = split(diagB, 0.61, 0.9999)
ang = math.radians(120)
endL = (C1[0] + R * math.cos(ang), C1[1] + R * math.sin(ang))
pathB1 = f"M {f(b1[0])} C {f(b1[1])} {f(b1[2])} {f(b1[3])}"
pathB2 = f"M {f(b2[0])} C {f(b2[1])} {f(b2[2])} {f(b2[3])} A {R} {R} 0 0 0 {f(endL)}"
# F-Querbalken
bars = f"M {stemX-25} 470 L {stemX+86} 470 M {stemX} 540 L {stemX+66} 540"

def svg(variant='dark', scale=1.0, rounded=False):
    if variant == 'tinted':
        bg = '<rect width="1024" height="1024" fill="#000"/>'
        stroke = '#fff'
        grad = ''
    else:
        if variant == 'light':
            bg = ('<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">'
                  '<stop offset="0" stop-color="#f3f8fd"/><stop offset="1" stop-color="#e7e9fb"/></linearGradient></defs>'
                  '<rect width="1024" height="1024" fill="url(#bg)"/>')
        else:
            a, b = ('#1b3657', '#171c43') if variant == 'dark' else ('#122842', '#0f1331')
            bg = ('<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">'
                  f'<stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient>'
                  '<radialGradient id="gl" cx=".5" cy=".45" r=".55"><stop offset="0" stop-color="#3a7bd5" stop-opacity=".18"/>'
                  '<stop offset="1" stop-color="#3a7bd5" stop-opacity="0"/></radialGradient></defs>'
                  '<rect width="1024" height="1024" fill="url(#bg)"/><rect width="1024" height="1024" fill="url(#gl)"/>')
        grad = ('<defs><linearGradient id="st" gradientUnits="userSpaceOnUse" x1="220" y1="0" x2="810" y2="0">'
                '<stop offset="0" stop-color="#1ee8c6"/><stop offset=".5" stop-color="#3f8de4"/><stop offset="1" stop-color="#9a3de8"/>'
                '</linearGradient></defs>')
        stroke = 'url(#st)'
    tr = f'translate({512*(1-scale):.1f} {512*(1-scale):.1f}) scale({scale})'
    g = (f'<g transform="{tr}" fill="none" stroke="{stroke}" stroke-width="{W}" stroke-linecap="butt" stroke-linejoin="round">'
         f'<path d="{pathA}"/><path d="{pathB1}"/><path d="{pathB2}"/><path d="{bars}" stroke-width="44"/></g>')
    clip = ' style="border-radius:22%"' if rounded else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"{clip}>{bg}{grad}{g}</svg>'

out = sys.argv[1]
for name, v, s in [('icon-dark', 'dark', 1.08), ('icon-darker', 'darker', 1.08), ('icon-tinted', 'tinted', 1.08),
                   ('icon-maskable', 'dark', 0.86), ('icon-logo', 'dark', 1.25)]:
    open(f'{out}/{name}.svg', 'w').write(svg(v, s))
print('ok')
