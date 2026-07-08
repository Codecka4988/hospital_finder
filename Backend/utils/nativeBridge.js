const { execFile } = require("child_process");
const path = require("path");


const calculateOptimalRoute = (startNode, destNode) => {
  return new Promise((resolve, reject) => {
   
    const binaryExt = process.platform === "win32" ? ".exe" : "";
    const binaryPath = path.join(__dirname, `../algorithms/routing${binaryExt}`);

  
    execFile(binaryPath, [startNode.toString(), destNode.toString()], (error, stdout, stderr) => {
      if (error) {
        return reject(new Error(`Native engine execution hook failure: ${error.message}`));
      }
      if (stderr) {
        return reject(new Error(`Native engine internal loop error stream: ${stderr}`));
      }

      try {
        
        const parsedData = JSON.parse(stdout.trim());
        resolve(parsedData);
      } catch (parseErr) {
        reject(new Error(`JSON payload compilation failure from stdout stream: ${parseErr.message}`));
      }
    });
  });
};

module.exports = { calculateOptimalRoute };