import { create } from 'zustand';
import {
  calculateDensity,
  checkEmergency,
  checkEmergencyUpload,
  detectTraffic,
  detectTrafficUpload,
  getEmergencyRoute,
  getIntersectionData,
  getSignalPlan,
  getSystemStatus
} from '../services/api.js';
import { laneOptions } from '../data/laneOptions.js';

const lanes = laneOptions.map((lane) => lane.id);

const mapCongestion = (level) => {
  if (!level) return 'medium';
  const normalized = level.toLowerCase();
  if (normalized === 'low') return 'low';
  if (normalized === 'medium') return 'medium';
  return 'high';
};

const buildLaneDensity = (density) => {
  if (!density) return {};
  return lanes.reduce((acc, lane) => {
    acc[lane] = {
      density_percent: density.density_percent,
      congestion_level: density.congestion_level
    };
    return acc;
  }, {});
};

const normalizeVehicleCounts = (counts) => ({
  cars: counts?.cars ?? 0,
  buses: counts?.buses ?? 0,
  trucks: counts?.trucks ?? 0,
  motorcycles: counts?.motorcycles ?? 0,
  total_vehicles: counts?.total_vehicles ?? 0
});

const isFileSource = (source) => {
  if (!source) return false;
  const value = source.trim();
  if (!value) return false;
  if (value.startsWith('rtsp://')) return false;
  if (value.startsWith('http://') || value.startsWith('https://')) return false;
  if (value.startsWith('camera:')) return false;
  if (/^[0-9]+$/.test(value)) return false;
  return true;
};

const initialState = {
  loading: false,
  error: null,
  statusMessage: 'Awaiting live feed.',
  liveSource: '',
  frameCursor: {},
  requestInFlight: false,
  streamUrl: '',
  streamSource: '',
  selectedIntersection: '',
  selectedLane: lanes[0] || 'lane_A',
  vehicleCounts: normalizeVehicleCounts(null),
  trafficDensity: null,
  signalPlan: null,
  emergencyStatus: {
    active: false,
    route: [],
    message: 'No emergency vehicle detected.'
  },
  intersectionData: [],
  systemStatus: null,
  lastUpdated: null
};

const useTrafficStore = create((set, get) => ({
  ...initialState,
  setError: (error) => set({ error }),
  clearError: () => set({ error: null }),
  setStatusMessage: (statusMessage) => set({ statusMessage }),
  setLiveSource: (source) =>
    set((state) => ({
      liveSource: source,
      frameCursor: source
        ? { ...state.frameCursor, [source]: 0 }
        : state.frameCursor,
      statusMessage: source ? null : 'Awaiting live feed.'
    })),
  clearLiveSource: () =>
    set({
      liveSource: '',
      statusMessage: 'Awaiting live feed.'
    }),
  setStreamInfo: ({ streamUrl, streamSource }) =>
    set({ streamUrl, streamSource }),
  clearStreamInfo: () => set({ streamUrl: '', streamSource: '' }),
  setSelectedIntersection: (intersectionId) =>
    set({ selectedIntersection: intersectionId }),
  setSelectedLane: (laneId) => set({ selectedLane: laneId }),
  fetchSystemStatus: async () => {
    try {
      const systemStatus = await getSystemStatus();
      set({ systemStatus });
    } catch (error) {
      set({ error: error?.response?.data?.detail || error.message });
    }
  },
  fetchIntersectionData: async () => {
    try {
      const data = await getIntersectionData();
      const intersections = (data?.intersections || [])
        .filter((intersection) => intersection.lat !== null && intersection.lon !== null)
        .map((intersection) => ({
          id: intersection.id,
          name: intersection.id,
          position: [intersection.lat, intersection.lon],
          congestion: 'medium'
        }));
      set((state) => ({
        intersectionData: intersections,
        selectedIntersection:
          state.selectedIntersection || intersections[0]?.id || ''
      }));
    } catch (error) {
      set({ error: error?.response?.data?.detail || error.message });
    }
  },
  fetchTrafficData: async ({
    videoPath,
    emergencyStart,
    emergencyDestination = 'Hospital'
  }) => {
    if (!videoPath) {
      set({
        statusMessage: 'Connect a live feed or upload a video to begin analytics.',
        error: null
      });
      return;
    }

    if (get().requestInFlight) {
      return;
    }

    const isInitialLoad = !get().lastUpdated;
    set({
      requestInFlight: true,
      loading: isInitialLoad,
      error: null,
      statusMessage: null
    });

    try {
      const trafficWindow = 30;
      const emergencyWindow = 60;
      const useCursor = isFileSource(videoPath);
      const cursor = useCursor ? get().frameCursor?.[videoPath] || 0 : 0;
      const startIntersection =
        emergencyStart || get().selectedIntersection || 'A';

      const vehicleCounts = await detectTraffic(videoPath, {
        maxFrames: trafficWindow,
        startFrame: cursor
      });
      const normalizedCounts = normalizeVehicleCounts(vehicleCounts);

      const trafficDensity = await calculateDensity(normalizedCounts);
      const laneDensityData = buildLaneDensity(trafficDensity);
      const signalResponse = await getSignalPlan(laneDensityData);

      const emergencyCheck = await checkEmergency(videoPath, {
        maxFrames: emergencyWindow,
        startFrame: cursor
      });
      let emergencyStatus = {
        active: emergencyCheck.detected,
        vehicleType: emergencyCheck.vehicle_type,
        confidence: emergencyCheck.confidence,
        route: [],
        message: emergencyCheck.message
      };

      if (emergencyCheck.detected) {
        const routeResponse = await getEmergencyRoute(
          startIntersection,
          emergencyDestination
        );
        emergencyStatus = {
          ...emergencyStatus,
          route: routeResponse.route || [],
          corridorSignals: routeResponse.signals,
          message: routeResponse.message
        };
      }

      const congestion = mapCongestion(trafficDensity?.congestion_level);
      const intersectionData = get().intersectionData.map((intersection) => ({
        ...intersection,
        congestion
      }));

      set({
        vehicleCounts: normalizedCounts,
        trafficDensity,
        signalPlan: signalResponse?.signal_plan ?? null,
        emergencyStatus,
        intersectionData,
        lastUpdated: new Date().toISOString(),
        frameCursor: useCursor
          ? {
              ...get().frameCursor,
              [videoPath]: cursor + trafficWindow
            }
          : get().frameCursor
      });
    } catch (error) {
      set({ error: error?.response?.data?.detail || error.message });
    } finally {
      set({ loading: false, requestInFlight: false });
    }
  },
  processVideoFile: async (file, emergencyStart = 'A', emergencyDestination = 'Hospital') => {
    if (!file) {
      set({ error: 'Please select a video file to process.' });
      return;
    }

    set({ loading: true, error: null, statusMessage: null });

    try {
      const vehicleCounts = await detectTrafficUpload(file);
      const normalizedCounts = normalizeVehicleCounts(vehicleCounts);

      const trafficDensity = await calculateDensity(normalizedCounts);
      const laneDensityData = buildLaneDensity(trafficDensity);
      const signalResponse = await getSignalPlan(laneDensityData);

      const emergencyCheck = await checkEmergencyUpload(file);
      let emergencyStatus = {
        active: emergencyCheck.detected,
        vehicleType: emergencyCheck.vehicle_type,
        confidence: emergencyCheck.confidence,
        route: [],
        message: emergencyCheck.message
      };

      if (emergencyCheck.detected) {
        const routeResponse = await getEmergencyRoute(
          emergencyStart,
          emergencyDestination
        );
        emergencyStatus = {
          ...emergencyStatus,
          route: routeResponse.route || [],
          corridorSignals: routeResponse.signals,
          message: routeResponse.message
        };
      }

      const congestion = mapCongestion(trafficDensity?.congestion_level);
      const intersectionData = get().intersectionData.map((intersection) => ({
        ...intersection,
        congestion
      }));

      set({
        vehicleCounts: normalizedCounts,
        trafficDensity,
        signalPlan: signalResponse?.signal_plan ?? null,
        emergencyStatus,
        intersectionData,
        lastUpdated: new Date().toISOString()
      });
    } catch (error) {
      set({ error: error?.response?.data?.detail || error.message });
    } finally {
      set({ loading: false });
    }
  }
}));

export default useTrafficStore;
