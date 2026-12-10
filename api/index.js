import { createHostedHandler } from "../hosted-deployment.js";

// Export the application; Vercel owns the listener and request lifecycle.
export default createHostedHandler(process.env);
