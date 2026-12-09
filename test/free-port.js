// A port nothing listens on now, picked by the system, for a server a test starts in a process of
// its own (a random one now and then hit something else running on the computer: EADDRINUSE).
import net from "node:net";

export function freePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.unref();
        probe.on("error", reject);
        probe.listen(0, () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}
