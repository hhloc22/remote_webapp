import React, { createContext, useContext, useState, useCallback } from "react";

export interface Machine {
  id: string;
  name: string;
  ip: string;
  status: "Online" | "Offline";
  lastSeen: string;
}

export interface ConnectedSession {
  machineId: string;
  machineName: string;
  machineIp: string;
}

interface AppContextType {
  machines: Machine[];
  connectedSessions: ConnectedSession[];
  activeSessionId: string | null;
  currentUser: { name: string; email: string };
  addMachine: (machine: Omit<Machine, "id">) => void;
  deleteMachine: (id: string) => void;
  connectMachine: (machine: Machine) => void;
  disconnectSession: (machineId: string) => void;
  setActiveSession: (machineId: string) => void;
  signOut: () => void;
}

const AppContext = createContext<AppContextType | null>(null);

const initialMachines: Machine[] = [
  { id: "m1", name: "PC-01", ip: "192.168.1.105", status: "Online", lastSeen: "Active now" },
  { id: "m2", name: "PC-02", ip: "192.168.1.108", status: "Online", lastSeen: "Active now" },
  { id: "m3", name: "PC-03", ip: "192.168.1.150", status: "Online", lastSeen: "Active now" },
  { id: "m4", name: "PC-04", ip: "192.168.1.201", status: "Offline", lastSeen: "15 min ago" },
];

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [machines, setMachines] = useState<Machine[]>(initialMachines);
  const [connectedSessions, setConnectedSessions] = useState<ConnectedSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [currentUser] = useState({ name: "Admin User", email: "admin@remotehub.io" });

  const addMachine = useCallback((machine: Omit<Machine, "id">) => {
    const id = `m${Date.now()}`;
    setMachines((prev) => [...prev, { ...machine, id }]);
  }, []);

  const deleteMachine = useCallback((id: string) => {
    setMachines((prev) => prev.filter((m) => m.id !== id));
    setConnectedSessions((prev) => prev.filter((s) => s.machineId !== id));
    setActiveSessionId((prev) => (prev === id ? null : prev));
  }, []);

  const connectMachine = useCallback((machine: Machine) => {
    setConnectedSessions((prev) => {
      if (prev.find((s) => s.machineId === machine.id)) return prev;
      return [...prev, { machineId: machine.id, machineName: machine.name, machineIp: machine.ip }];
    });
    setActiveSessionId(machine.id);
  }, []);

  const disconnectSession = useCallback((machineId: string) => {
    setConnectedSessions((prev) => {
      const next = prev.filter((s) => s.machineId !== machineId);
      // If the disconnected machine was the active session, switch to another or clear
      setActiveSessionId((current) => {
        if (current !== machineId) return current;
        return next.length > 0 ? next[0].machineId : null;
      });
      return next;
    });
  }, []);

  const setActiveSession = useCallback((machineId: string) => {
    setActiveSessionId(machineId);
  }, []);

  const signOut = useCallback(() => {
    setConnectedSessions([]);
    setActiveSessionId(null);
  }, []);

  return (
    <AppContext.Provider
      value={{
        machines,
        connectedSessions,
        activeSessionId,
        currentUser,
        addMachine,
        deleteMachine,
        connectMachine,
        disconnectSession,
        setActiveSession,
        signOut,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppContext must be used inside AppProvider");
  return ctx;
}
