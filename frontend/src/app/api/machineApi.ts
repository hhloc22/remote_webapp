import axios from "axios";

const API_BASE = "http://Onlycol:5000/api";

export const getMachines = () => axios.get(`${API_BASE}/machines`);
export const getDashboardStats = () => axios.get(`${API_BASE}/dashboard/stats`);