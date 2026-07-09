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

const firstAidProtocols = {
  cardiology: [
    "Have the patient sit down, rest calmly, and avoid any physical exertion.",
    "Loosen tight clothing around the neck and chest to facilitate airflow.",
    "If the patient has a known heart condition and a prescribed nitroglycerin dose, administer it immediately.",
    "Be prepared to perform CPR if the individual loses consciousness or pulse."
  ],
  neurology: [
    "Note the exact time symptoms started—this is critical for clinical stroke timelines.",
    "If the patient is having a seizure, clear the surrounding area of hard or sharp objects; do not restrain them or place anything in their mouth.",
    "Keep the patient lying down on their side (recovery position) if they are vomiting or unconscious to keep the airway clear.",
    "Do not give the patient anything to eat or drink due to potential choking hazards."
  ],
  orthopedics: [
    "Immobilize the injured limb immediately; do not attempt to realign, push back, or manipulate a deformed bone or joint.",
    "Apply a clean cold pack or ice wrapped in a cloth to the area to minimize swelling (15-20 minutes max).",
    "If there is skin breakage near the fracture, cover it gently with a sterile dressing or clean cloth; do not flush the wound forcefully.",
    "Keep the injured area elevated above the heart level if possible to reduce throbbing."
  ],
  trauma: [
    "Apply direct, firm pressure to any bleeding wounds using a clean cloth or sterile dressing until the bleeding stops.",
    "For burns, cool the burn area immediately with cool running water for 10-20 minutes; never apply ice, butter, or ointments.",
    "If an object is embedded in the body, leave it in place to prevent severe blood loss; stabilize it with bulky dressings.",
    "Keep the patient warm with a blanket and elevate their legs slightly if they show signs of shock (pale skin, rapid breathing)."
  ],
  general: [
    "Keep the patient in a comfortable, resting position and monitor their breathing continuously.",
    "Gather the patient's ID, current medications, and known allergy lists so they are ready for the triage desk.",
    "Stay calm and reassure the patient to prevent anxiety from accelerating their heart rate.",
    "Avoid giving heavy meals or medications until evaluated by an emergency medical officer."
  ]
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
    
     if (isolatedSpecialist !== "General") {
      query.specialists = { $in: [isolatedSpecialist] };
    }

    const candidateHospitals = await Hospital.find(query).limit(3);
    const scoredResults = await rankHospitalsByMetrics(candidateHospitals);

    const aggregateLatency = scoredResults.reduce((acc, h) => acc + (h.engineLatencyUs || 0), 0);

     const precautions = firstAidProtocols[aiSelection] || firstAidProtocols["general"];

    res.json({ 
      success: true, 
      aiClassification: isolatedSpecialist, 
      engineLatencyUs: aggregateLatency,
      precautions: precautions,
      hospitals: scoredResults
    });
  } catch (error) {
    console.error("Triage controller failure:", error);
    res.status(500).json({ success: false, error: "AI processing or ranking failed." });
  }
};