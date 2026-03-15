import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

// Central Axios client for FastAPI integration.
const apiClient = axios.create({
  baseURL: `${baseURL}/api/v1`,
  timeout: 10000
});

export const getHealthStatus = async () => {
  const { data } = await apiClient.get('/health');
  return data;
};

export const detectTraffic = async (videoPath, options = {}) => {
  const { maxFrames = 30, startFrame = 0 } = options;
  const { data } = await apiClient.post('/traffic/detect', {
    video_path: videoPath,
    max_frames: maxFrames,
    start_frame: startFrame
  });
  return data;
};

export const detectTrafficUpload = async (file) => {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await apiClient.post('/traffic/detect/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return data;
};

export const uploadTrafficVideo = async (file) => {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await apiClient.post('/traffic/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return data;
};

export const getTrafficStreamUrl = (source, params = {}) => {
  const base = apiClient.defaults.baseURL;
  const query = new URLSearchParams({
    source,
    ...params
  });
  return `${base}/traffic/stream?${query.toString()}`;
};

export const calculateDensity = async (vehicleCounts, laneCapacity) => {
  const { data } = await apiClient.post('/traffic/density', {
    vehicle_counts: vehicleCounts,
    lane_capacity: laneCapacity
  });
  return data;
};

export const getSignalPlan = async (densityData, cycleTime) => {
  const { data } = await apiClient.post('/traffic/signals', {
    lane_density_data: densityData,
    cycle_time: cycleTime
  });
  return data;
};

export const checkEmergency = async (videoPath, options = {}) => {
  const { maxFrames = 60, startFrame = 0 } = options;
  const { data } = await apiClient.post('/emergency/check', {
    video_path: videoPath,
    max_frames: maxFrames,
    start_frame: startFrame
  });
  return data;
};

export const checkEmergencyUpload = async (file) => {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await apiClient.post('/emergency/check/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return data;
};

export const getEmergencyRoute = async (start, destination) => {
  const { data } = await apiClient.post('/emergency/route', {
    start,
    destination
  });
  return data;
};

export const getSystemStatus = async () => {
  const { data } = await apiClient.get('/system/status');
  return data;
};

// Optional helper for mapping intersections.
export const getIntersectionData = async () => {
  const { data } = await apiClient.get('/system/intersections');
  return data;
};

export default apiClient;
