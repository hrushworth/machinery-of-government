import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        open: true,
    },
    build: {
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
                        { name: 'vendor-cytoscape', test: /node_modules[\\/]cytoscape[\\/]/ },
                        { name: 'vendor-recharts', test: /node_modules[\\/]recharts[\\/]/ },
                    ],
                },
            },
        },
    },
});
