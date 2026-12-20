import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { AnalysisResponse, BBox, DeploymentZone, LatLng, PointAssessment, RouteResult } from '../api';
import { scoreColor } from '../lib';

export type Tool = 'pan' | 'aoi' | 'route' | 'intel';

interface Props {
  analysis: AnalysisResponse | null;
  aoi: BBox | null;
  activeLayer: string | null;
  layerOpacity: number;
  showLabels: boolean;
  showZones: boolean;
  showRoute: boolean;
  zones: DeploymentZone[];
  selectedZoneId: string | null;
  route: RouteResult | null;
  routeWaypoints: LatLng[];
  point: PointAssessment | null;
  tool: Tool;
  onAoiChange: (bbox: BBox) => void;
  onAddWaypoint: (p: LatLng) => void;
  onInspectPoint: (p: LatLng) => void;
  onSelectZone: (zone: DeploymentZone | null) => void;
  onToolChange: (t: Tool) => void;
}

const ISTANBUL: LatLng = { lat: 41.18, lng: 28.98 };

export default function MapView(props: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.ImageOverlay | null>(null);
  const aoiRef = useRef<L.Rectangle | null>(null);
  const routeRef = useRef<L.LayerGroup | null>(null);
  const zoneRef = useRef<L.LayerGroup | null>(null);
  const pointRef = useRef<L.LayerGroup | null>(null);
  const waypointRef = useRef<L.LayerGroup | null>(null);
  const dragStart = useRef<L.LatLng | null>(null);
  const toolRef = useRef<Tool>(props.tool);
  const callbacksRef = useRef(props);
  const [mapReady, setMapReady] = useState(false);

  toolRef.current = props.tool;
  callbacksRef.current = props;

  // --- init --------------------------------------------------------------
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [ISTANBUL.lat, ISTANBUL.lng],
      zoom: 11,
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
      }
    ).addTo(map);

    routeRef.current = L.layerGroup().addTo(map);
    zoneRef.current = L.layerGroup().addTo(map);
    pointRef.current = L.layerGroup().addTo(map);
    waypointRef.current = L.layerGroup().addTo(map);

    // --- AOI drag ---------------------------------------------------------
    const dragRect = L.rectangle(
      [
        [0, 0],
        [0, 0],
      ],
      { color: '#37d6c4', weight: 1, dashArray: '4 4', fillOpacity: 0.08 }
    );

    const onDown = (e: L.LeafletMouseEvent) => {
      if (toolRef.current !== 'aoi') return;
      dragStart.current = e.latlng;
      dragRect.setBounds(L.latLngBounds(e.latlng, e.latlng));
      dragRect.addTo(map);
    };
    const onMove = (e: L.LeafletMouseEvent) => {
      if (toolRef.current === 'aoi' && dragStart.current) {
        dragRect.setBounds(L.latLngBounds(dragStart.current, e.latlng));
      }
    };
    const onUp = (e: L.LeafletMouseEvent) => {
      if (toolRef.current === 'aoi' && dragStart.current) {
        const b = L.latLngBounds(dragStart.current, e.latlng);
        dragStart.current = null;
        dragRect.remove();
        if (b.getNorth() - b.getSouth() > 0.002 && b.getEast() - b.getWest() > 0.002) {
          callbacksRef.current.onAoiChange({
            west: b.getWest(),
            south: b.getSouth(),
            east: b.getEast(),
            north: b.getNorth(),
          });
        }
        callbacksRef.current.onToolChange('pan');
      }
    };
    const onClick = (e: L.LeafletMouseEvent) => {
      const latlng = { lat: e.latlng.lat, lng: e.latlng.lng };
      if (toolRef.current === 'route') callbacksRef.current.onAddWaypoint(latlng);
      else if (toolRef.current === 'intel') callbacksRef.current.onInspectPoint(latlng);
    };

    map.on('mousedown', onDown);
    map.on('mousemove', onMove);
    map.on('mouseup', onUp);
    map.on('click', onClick);

    mapRef.current = map;
    setMapReady(true);

    return () => {
      map.off();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cursor feedback per tool.
  useEffect(() => {
    if (!mapRef.current) return;
    const el = mapRef.current.getContainer();
    el.style.cursor = props.tool === 'pan' ? '' : 'crosshair';
    if (props.tool === 'aoi') mapRef.current.dragging.disable();
    else mapRef.current.dragging.enable();
  }, [props.tool]);

  // --- AOI rectangle ------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (aoiRef.current) {
      aoiRef.current.remove();
      aoiRef.current = null;
    }
    if (!props.aoi) return;
    const { west, south, east, north } = props.aoi;
    const rect = L.rectangle(
      [
        [south, west],
        [north, east],
      ],
      {
        color: '#37d6c4',
        weight: 1.5,
        fillOpacity: 0.02,
        dashArray: '6 4',
        interactive: false,
      }
    ).addTo(map);
    aoiRef.current = rect;
    map.fitBounds(rect.getBounds(), { padding: [28, 28], animate: true });
  }, [props.aoi, mapReady]);

  // --- Overlay image ------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !props.analysis) return;
    if (overlayRef.current) {
      overlayRef.current.remove();
      overlayRef.current = null;
    }
    if (!props.activeLayer) return;
    const layer = props.analysis.layers.find((l) => l.key === props.activeLayer);
    if (!layer) return;
    const b = props.analysis.bounds;
    const overlay = L.imageOverlay(layer.url, [
      [b.south, b.west],
      [b.north, b.east],
    ], {
      opacity: props.layerOpacity,
      interactive: false,
      className: 'terrain-overlay',
    });
    overlay.addTo(map);
    overlayRef.current = overlay;

    return () => {
      overlay.remove();
    };
  }, [props.analysis, props.activeLayer, props.layerOpacity]);

  // --- Labels toggle ------------------------------------------------------
  const labelsRef = useRef<L.TileLayer | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (props.showLabels && !labelsRef.current) {
      labelsRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19, opacity: 0.85, pane: 'shadowPane' }
      ).addTo(map);
    } else if (!props.showLabels && labelsRef.current) {
      labelsRef.current.remove();
      labelsRef.current = null;
    }
  }, [props.showLabels]);

  // --- Zones --------------------------------------------------------------
  useEffect(() => {
    const group = zoneRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();
    if (!props.showZones) return;
    const picking = props.tool === 'route' || props.tool === 'intel' || props.tool === 'aoi';
    for (const zone of props.zones) {
      const selected = props.selectedZoneId === zone.id;
      const color = selected ? '#37d6c4' : '#4a9fe0';
      const poly = L.polygon(
        zone.polygon.map((p) => [p.lat, p.lng]),
        {
          color,
          weight: selected ? 2 : 1,
          dashArray: '5 4',
          fillColor: color,
          fillOpacity: selected ? 0.2 : 0.08,
          interactive: !picking,
        }
      );
      poly.bindTooltip(
        `<b>${zone.rank}. ${zone.capacityLabel}</b><br/>Mobility ${zone.meanScore} · Concealment ${Math.round(
          zone.concealment * 100
        )}%<br/>${zone.usableHa} ha usable`,
        { sticky: true, className: 'route-label' }
      );
      poly.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        props.onSelectZone(zone);
      });
      poly.addTo(group);

      const icon = L.divIcon({
        className: '',
        html: `<div class="zone-badge" style="background:${
          selected ? '#37d6c4' : 'rgba(9,15,20,0.9)'
        };color:${selected ? '#05080a' : '#7cbcdf'};border-color:${color}">${zone.rank}</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      L.marker([zone.centroid.lat, zone.centroid.lng], { icon, interactive: !picking })
        .on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          props.onSelectZone(zone);
        })
        .addTo(group);
    }
  }, [props.zones, props.selectedZoneId, props.showZones, props.tool]);

  // --- Route --------------------------------------------------------------
  useEffect(() => {
    const group = routeRef.current;
    if (!group) return;
    group.clearLayers();
    if (!props.showRoute || !props.route) return;
    const coords = props.route.coordinates.map((c) => [c.lat, c.lng] as [number, number]);
    if (coords.length < 2) return;
    // Casing for legibility.
    L.polyline(coords, { color: '#05080a', weight: 7, opacity: 0.75, interactive: false }).addTo(group);
    // Colour each sampled segment by its mobility score.
    const segs = props.route.segments;
    segs.forEach((seg) => {
      L.polyline(
        [
          [seg.from.lat, seg.from.lng],
          [seg.to.lat, seg.to.lng],
        ],
        { color: scoreColor(seg.score), weight: 3, opacity: 0.95, interactive: false }
      ).addTo(group);
    });
    // Endpoints.
    const icon = (label: string, cls: string) =>
      L.divIcon({
        className: '',
        html: `<div class="wpt ${cls}">${label}</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
    L.marker(coords[0], { icon: icon('S', 'start'), interactive: false }).addTo(group);
    L.marker(coords[coords.length - 1], { icon: icon('E', 'end'), interactive: false }).addTo(group);
  }, [props.route, props.showRoute]);

  // --- Waypoints ----------------------------------------------------------
  useEffect(() => {
    const group = waypointRef.current;
    if (!group) return;
    group.clearLayers();
    props.routeWaypoints.forEach((wp, i) => {
      const icon = L.divIcon({
        className: '',
        html: `<div class="waypoint-dot">${i + 1}</div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });
      L.marker([wp.lat, wp.lng], { icon, interactive: false }).addTo(group);
    });
  }, [props.routeWaypoints]);

  // --- Inspected point ----------------------------------------------------
  useEffect(() => {
    const group = pointRef.current;
    if (!group) return;
    group.clearLayers();
    if (!props.point) return;
    const a = props.point.assessments[0];
    const color = a ? scoreColor(a.score) : '#37d6c4';
    const icon = L.divIcon({
      className: '',
      html: `<div class="inspect-marker" style="--c:${color}"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    L.marker([props.point.lat, props.point.lng], { icon, interactive: false }).addTo(group);
  }, [props.point]);

  return <div ref={containerRef} style={{ height: '100%', width: '100%' }} />;
}
