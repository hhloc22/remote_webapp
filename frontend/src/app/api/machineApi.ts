import axios from "axios";
import { apiUrl } from "../config/apiConfig";

export const getMachines = () => axios.get(apiUrl("/machines"));
export const getDashboardStats = () => axios.get(apiUrl("/dashboard/stats"));