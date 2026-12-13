/// <reference types="vite/client" />

interface Window {
  AndroidBridge?: {
    exit?: () => void;
  };
}

