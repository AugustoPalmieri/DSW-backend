import fs from "fs";
import path from "path";

function findProjectRoot(startDir: string): string {
    let current = startDir;
    for (let i = 0; i < 5; i++) {
        if (fs.existsSync(path.join(current, "package.json"))) {
            return current;
        }
        const parent = path.dirname(current);
        if (parent === current) break;
        current = parent;
    }
    return startDir;
}

export const uploadsDir = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : path.join(findProjectRoot(process.cwd()), "uploads");
