#!/usr/bin/env python3
# Genera public/js/mapa-mexico.js, los contornos de los 32 estados del mapa de ganadores.
#
# Fuente: los municipios de CONABIO 2023 en GeoJSON, del repositorio PhantomInsights/mexico-geojson
# (licencia MIT). Uso:
#
#   git clone --depth 1 https://github.com/PhantomInsights/mexico-geojson
#   python3 scripts/generar-mapa.py mexico-geojson/2023/states
#
# Sin dependencias: junta los municipios de cada estado quitando las aristas que comparten,
# parte las fronteras en arcos entre los puntos donde se juntan tres estados (o estado y mar),
# simplifica cada arco una sola vez (Douglas-Peucker) para que los vecinos sigan embonando, y
# escribe los trazos ya proyectados.
import json, os, math, sys

SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'js', 'mapa-mexico.js')
from collections import defaultdict

CARPETA = sys.argv[1] if len(sys.argv) > 1 else 'mexico-geojson/2023/states'
Q = 1e3  # cuantización: milésimas de grado (~110 m)
TOLERANCIA = 0.035  # grados: el mapa mide ~560 unidades de ancho, así que se pierde menos de media unidad

NOMBRES = {  # nombre del archivo → código ISO
 'Aguascalientes':'AGU','Baja California':'BCN','Baja California Sur':'BCS','Campeche':'CAM','Chiapas':'CHP',
 'Chihuahua':'CHH','Ciudad de México':'CMX','Coahuila de Zaragoza':'COA','Colima':'COL','Durango':'DUR',
 'Guanajuato':'GUA','Guerrero':'GRO','Hidalgo':'HID','Jalisco':'JAL','México':'MEX','Michoacán de Ocampo':'MIC',
 'Morelos':'MOR','Nayarit':'NAY','Nuevo León':'NLE','Oaxaca':'OAX','Puebla':'PUE','Querétaro':'QUE',
 'Quintana Roo':'ROO','San Luis Potosí':'SLP','Sinaloa':'SIN','Sonora':'SON','Tabasco':'TAB','Tamaulipas':'TAM',
 'Tlaxcala':'TLA','Veracruz de Ignacio de la Llave':'VER','Yucatán':'YUC','Zacatecas':'ZAC'}

def anillos(geom):
    if geom['type'] == 'Polygon':
        yield from geom['coordinates']
    elif geom['type'] == 'MultiPolygon':
        for p in geom['coordinates']:
            yield from p

duenos = defaultdict(set)  # arista no dirigida -> estados
for archivo in sorted(os.listdir(CARPETA)):
    nombre = archivo[:-5]
    codigo = NOMBRES.get(nombre)
    if not codigo:
        print('sin código:', nombre, file=sys.stderr); continue
    cuenta = defaultdict(int)
    for f in json.load(open(os.path.join(CARPETA, archivo)))['features']:
        for anillo in anillos(f['geometry']):
            pts = [(round(x * Q), round(y * Q)) for x, y in anillo]
            for a, b in zip(pts, pts[1:]):
                if a != b:
                    cuenta[(a, b) if a < b else (b, a)] += 1
    for arista, n in cuenta.items():
        if n % 2 == 1:  # las aristas entre municipios del mismo estado aparecen dos veces
            duenos[arista].add(codigo)
    print(codigo, sum(1 for n in cuenta.values() if n % 2), file=sys.stderr)

# Grafo de fronteras. Un vértice es nudo si no tiene grado 2 o si cambia el par de estados.
vecinos = defaultdict(list)
for (a, b), d in duenos.items():
    vecinos[a].append((b, frozenset(d)))
    vecinos[b].append((a, frozenset(d)))
def es_nudo(v):
    vs = vecinos[v]
    return len(vs) != 2 or vs[0][1] != vs[1][1]

usadas = set()
arcos = []  # (puntos, estados)
def arista(a, b): return (a, b) if a < b else (b, a)
for inicio in list(vecinos):
    if not es_nudo(inicio): continue
    for siguiente, d in vecinos[inicio]:
        if arista(inicio, siguiente) in usadas: continue
        camino = [inicio, siguiente]; usadas.add(arista(inicio, siguiente))
        while not es_nudo(camino[-1]):
            actual = camino[-1]
            for n, _ in vecinos[actual]:
                if arista(actual, n) not in usadas:
                    usadas.add(arista(actual, n)); camino.append(n); break
            else:
                break
        arcos.append((camino, d))
# Anillos sin nudos (islas, o estados rodeados por uno solo).
for v in list(vecinos):
    for n, d in vecinos[v]:
        if arista(v, n) in usadas: continue
        camino = [v, n]; usadas.add(arista(v, n))
        while camino[-1] != v:
            actual = camino[-1]
            for m, _ in vecinos[actual]:
                if arista(actual, m) not in usadas:
                    usadas.add(arista(actual, m)); camino.append(m); break
            else:
                break
        arcos.append((camino, d))
print('arcos', len(arcos), file=sys.stderr)

# Proyección: equirectangular con la escala de longitud de 23.5° N.
K = math.cos(math.radians(23.5))
def proyectar(p):
    x, y = p[0] / Q, p[1] / Q
    return (x * K, -y)

def dp(pts, tol):
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]
    ax, ay = a; bx, by = b
    dx, dy = bx - ax, by - ay
    largo = math.hypot(dx, dy)
    peor, idx = -1, 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        d = abs(dy * px - dx * py + bx * ay - by * ax) / largo if largo else math.hypot(px - ax, py - ay)
        if d > peor: peor, idx = d, i
    if peor <= tol: return [a, b]
    return dp(pts[:idx + 1], tol)[:-1] + dp(pts[idx:], tol)

sys.setrecursionlimit(100000)
simplificados = []
for camino, d in arcos:
    pts = [proyectar(p) for p in camino]
    s = dp(pts, TOLERANCIA)
    if len(s) == 2 and s[0] == s[-1]: continue
    simplificados.append((s, d))

# Cada estado: encadena sus arcos en anillos.
estados = defaultdict(list)
for s, d in simplificados:
    for e in d: estados[e].append(s)

def encadenar(segmentos):
    restantes = [list(s) for s in segmentos]
    anillos = []
    while restantes:
        anillo = restantes.pop()
        cambio = True
        while anillo[0] != anillo[-1] and cambio:
            cambio = False
            for i, s in enumerate(restantes):
                if s[0] == anillo[-1]: anillo += s[1:]
                elif s[-1] == anillo[-1]: anillo += s[::-1][1:]
                elif s[-1] == anillo[0]: anillo = s + anillo[1:]
                elif s[0] == anillo[0]: anillo = s[::-1] + anillo[1:]
                else: continue
                restantes.pop(i); cambio = True; break
        anillos.append(anillo)
    return anillos

def area(anillo):
    return 0.5 * sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(anillo, anillo[1:]))

salida = {}
for codigo, segs in estados.items():
    anillos_ = [a for a in encadenar(segs) if len(a) >= 4]
    grandes = [a for a in anillos_ if abs(area(a)) > 0.02]  # quita islotes
    salida[codigo] = grandes
xs = [x for an in salida.values() for a in an for x, _ in a]; ys = [y for an in salida.values() for a in an for _, y in a]
print('caja', min(xs), max(xs), min(ys), max(ys), 'puntos', len(xs), file=sys.stderr)

# ---- Proyección final, puntos de las etiquetas y escritura del módulo ----
d = salida
xs = [x for an in d.values() for a in an for x, _ in a]; ys = [y for an in d.values() for a in an for _, y in a]
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
ANCHO = 560.0
escala = ANCHO / (x1 - x0)
alto = (y1 - y0) * escala
def t(p): return ((p[0] - x0) * escala, (p[1] - y0) * escala)

def dentro(px, py, anillo):
    c = False
    for (ax, ay), (bx, by) in zip(anillo, anillo[1:]):
        if (ay > py) != (by > py) and px < (bx - ax) * (py - ay) / (by - ay) + ax:
            c = not c
    return c

def distancia_borde(px, py, anillo):
    mejor = 1e9
    for (ax, ay), (bx, by) in zip(anillo, anillo[1:]):
        dx, dy = bx - ax, by - ay
        l = dx * dx + dy * dy
        u = 0 if l == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l))
        mejor = min(mejor, math.hypot(ax + u * dx - px, ay + u * dy - py))
    return mejor

trazos, etiquetas = {}, {}
for codigo, anillos in sorted(d.items()):
    proyectados = [[t(p) for p in a] for a in anillos]
    trazos[codigo] = ' '.join('M' + ' '.join(f'{x:.1f} {y:.1f}' for x, y in a[:-1]) + 'Z' for a in proyectados)
    # Punto de la etiqueta: el más alejado del borde dentro del anillo más grande.
    def area(a): return abs(0.5 * sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(a, a[1:])))
    mayor = max(proyectados, key=area)
    ax_ = [x for x, _ in mayor]; ay_ = [y for _, y in mayor]
    mejor, punto = -1, (sum(ax_) / len(ax_), sum(ay_) / len(ay_))
    paso = max(0.5, (max(ax_) - min(ax_)) / 40)
    y = min(ay_)
    while y <= max(ay_):
        x = min(ax_)
        while x <= max(ax_):
            if dentro(x, y, mayor):
                dist = distancia_borde(x, y, mayor)
                if dist > mejor: mejor, punto = dist, (x, y)
            x += paso
        y += paso
    etiquetas[codigo] = [round(punto[0], 1), round(punto[1], 1)]

with open(SALIDA, 'w') as f:
    f.write('''// Contornos de los 32 estados para el mapa de ganadores, ya proyectados y simplificados.
// Generado por scripts/generar-mapa.py a partir de los municipios de CONABIO 2023
// (repositorio PhantomInsights/mexico-geojson, licencia MIT). No se edita a mano.

''')
    f.write(f'export const MAPA_ANCHO = {ANCHO:.0f};\nexport const MAPA_ALTO = {alto:.0f};\n\n')
    f.write('/** Trazo SVG de cada estado, por código ISO. */\nexport const TRAZOS = ' + json.dumps(trazos, ensure_ascii=False, indent=1) + ';\n\n')
    f.write('/** Punto dentro de cada estado, lejos de sus bordes, para su número de ganadores. */\nexport const ETIQUETAS = ' + json.dumps(etiquetas) + ';\n')
print('alto', round(alto), 'bytes', sum(len(v) for v in trazos.values()), file=sys.stderr)
