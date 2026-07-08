const Hospital = require("../models/Hospital");
const { GoogleGenAI, Type } = require("@google/genai");
const { calculateOptimalRoute } = require("../utils/nativeBridge");

const ai = new GoogleGenAI({ 
  apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "" 
});


const localTaxonomyFallback = (description) => {
  const lowerText = description.toLowerCase();
  if (lowerText.includes("chest") || lowerText.includes("heart") || lowerText.includes("cardiac") || lowerText.includes("stroke")) {
    return "cardiology";
  } else if (lowerText.includes("brain") || lowerText.includes("paralysis") || lowerText.includes("seizure")) {
    return "neurology";
  } else if (lowerText.includes("fracture") || lowerText.includes("bone") || lowerText.includes("joint")) {
    return "orthopedics";
  } else if (lowerText.includes("accident") || lowerText.includes("bleeding") || lowerText.includes("stab") || lowerText.includes("burn")) {
    return "trauma";
  }
  return "general"; 
};


const rankHospitalsByMetrics = async (candidateHospitals, userNodeId = 0) => {
  const scoredHospitals = await Promise.all(
    candidateHospitals.map(async (hospital, index) => {
      try {
   
        const destinationNodeId = (index % 5) + 1;
        const routingData = await calculateOptimalRoute(userNodeId, destinationNodeId);
        const roadDistance = routingData.roadDistance || 10; 
        if (routingData.executionTimeUs !== undefined) {
          console.log(`[C++ Execution Core] Node index ${destinationNodeId} calculated in ${routingData.executionTimeUs} microseconds.`);
        }
        const availableBeds = hospital.beds.available || 1;
        const rating = hospital.rating || 3.0;
        const compositeScore = (roadDistance * 1.5) + (100 / availableBeds) + (50 / rating);

        return {
          ...hospital.toObject(),
          roadDistance,
          path: routingData.path,
          engineLatencyUs: routingData.executionTimeUs || 0, 
          compositeScore: parseFloat(compositeScore.toFixed(2))
        };
      } catch (err) {
        console.error(`Routing scoring computation skipped for ${hospital.name}:`, err.message);
        return {
          ...hospital.toObject(),
          roadDistance: null,
          path: [],
          engineLatencyUs: 0,
          compositeScore: Infinity 
        };
      }
    })
  );

  
  return scoredHospitals.sort((a, b) => a.compositeScore - b.compositeScore);
};
exports.getNearbyHospitals = async (req, res) => {
  try {
    const { lat, lng, specialist } = req.query;
    if (!lat || !lng) return res.status(400).json({ error: "Missing coordinates" });
    
    let query = {
      isActive: true,
      geo: {
        $near: {
          $geometry: { type: "Point", coordinates: [parseFloat(lng), parseFloat(lat)] },
          $maxDistance: 80000 
        }
      }
    };

    if (specialist) {
      const mapping = { 'orthopedics': 'Orthopedic', 'trauma': 'Trauma Surgeon' };
      query.specialists = mapping[specialist.toLowerCase()] || specialist;
    }

   
    const candidateHospitals = await Hospital.find(query).limit(5);
    const scoredResults = await rankHospitalsByMetrics(candidateHospitals);

    res.json({ 
      success: true, 
      count: scoredResults.length, 
      hospitals: scoredResults 
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};


exports.triageAiSearch = async (req, res) => {
  try {
    const { emergencyDescription, lat, lng } = req.body;
    if (!emergencyDescription || !lat || !lng) {
      return res.status(400).json({ error: "Required fields missing parameters." });
    }
    
    let aiSelection;
    try {
      const aiCallPromise = async () => {
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: `Classify: "${emergencyDescription}"`,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: { 
                specialistRequired: { 
                  type: Type.STRING, 
                  enum: ["cardiology", "neurology", "orthopedics", "trauma", "general"] 
                } 
              },
              required: ["specialistRequired"],
            },
          },
        });
        return JSON.parse(response.text).specialistRequired;
      };

      const timeoutBoundaryPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("AI_GATEWAY_TIMEOUT")), 4000) 
      );

      aiSelection = await Promise.race([aiCallPromise(), timeoutBoundaryPromise]);

    } catch (aiErr) {
      console.warn(`AI Pipeline bypassed or timed out (${aiErr.message}). Engaging local regex dictionary fallback optimization.`);
      aiSelection = localTaxonomyFallback(emergencyDescription);
    }

    const mapping = { 
      "cardiology": "Cardiologist", 
      "neurology": "Neurologist", 
      "orthopedics": "Orthopedic", 
      "trauma": "Trauma Surgeon", 
      "general": "General" 
    };
    const isolatedSpecialist = mapping[aiSelection] || "General";

    let query = { 
      isActive: true, 
      geo: { 
        $near: { 
          $geometry: { type: "Point", coordinates: [parseFloat(lng), parseFloat(lat)] }, 
          $maxDistance: 120000 
        } 
      } 
    };
    
    if (isolatedSpecialist !== "General") query.specialists = isolatedSpecialist;

    
    const candidateHospitals = await Hospital.find(query).limit(3);
    const scoredResults = await rankHospitalsByMetrics(candidateHospitals);

   
    const aggregateLatency = scoredResults.reduce((acc, h) => acc + (h.engineLatencyUs || 0), 0);

    res.json({ 
      success: true, 
      aiClassification: isolatedSpecialist, 
      engineLatencyUs: aggregateLatency,
      hospitals: scoredResults
    });
  } catch (error) {
    console.error("Triage controller failure:", error);
    res.status(500).json({ success: false, error: "AI processing or ranking failed." });
  }
};