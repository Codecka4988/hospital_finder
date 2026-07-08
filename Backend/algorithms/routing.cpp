#include <bits/stdc++.h>
#include <vector>
#include <queue>
#include <limits>
#include <string>
#include <chrono> 
using namespace std;

struct Edge {
    int to;
    double distance; 
};

struct Node {
    int id;
    double dist;
    bool operator>(const Node& other) const {
        return dist > other.dist;
    }
};

pair<vector<double>, vector<int>> dijkstra(int start, int totalNodes, const vector<vector<Edge>>& adj) {
    vector<double> dist(totalNodes, numeric_limits<double>::infinity());
    vector<int> parent(totalNodes, -1);
    priority_queue<Node, vector<Node>, greater<Node>> pq;

    dist[start] = 0;
    pq.push({start, 0});

    while (!pq.empty()) {
        int u = pq.top().id;
        double d = pq.top().dist;
        pq.pop();

        if (d > dist[u]) continue;

        for (const auto& edge : adj[u]) {
            if (dist[u] + edge.distance < dist[edge.to]) {
                dist[edge.to] = dist[u] + edge.distance;
                parent[edge.to] = u;
                pq.push({edge.to, dist[edge.to]});
            }
        }
    }
    return {dist, parent};
}

int main(int argc, char* argv[]) {
    if (argc < 3) {
        cout << "{\"success\":false,\"error\":\"Missing arguments\"}" << endl;
        return 1;
    }

    int startNode = stoi(argv[1]);
    int destNode = stoi(argv[2]);
    int totalNodes = 6;
    vector<vector<Edge>> adj(totalNodes);

    
    adj[0].push_back({1, 4.2});  adj[0].push_back({2, 2.5});
    adj[1].push_back({3, 5.1});  adj[1].push_back({0, 4.2});
    adj[2].push_back({1, 1.2});  adj[2].push_back({4, 8.3});
    adj[3].push_back({5, 2.1});  adj[3].push_back({1, 5.1});
    adj[4].push_back({3, 1.8});  adj[4].push_back({5, 4.7});
    adj[5].push_back({4, 4.7});

    if (startNode >= totalNodes || destNode >= totalNodes || startNode < 0 || destNode < 0) {
        cout << "{\"success\":false,\"error\":\"Out of bounds nodes\"}" << endl;
        return 1;
    }

    
    auto startTime = chrono::high_resolution_clock::now();

    pair<vector<double>, vector<int>> Krrish = dijkstra(startNode, totalNodes, adj);

    
    auto endTime = chrono::high_resolution_clock::now();
    
    
    auto duration = chrono::duration_cast<chrono::microseconds>(endTime - startTime).count();

    auto distances = Krrish.first;
    auto parents = Krrish.second;
    vector<int> path;
    if (distances[destNode] != numeric_limits<double>::infinity()) {
        for (int v = destNode; v != -1; v = parents[v]) {
            path.insert(path.begin(), v);
        }
    }

    
    cout << "{\"success\":true,\"roadDistance\":" << distances[destNode] 
         << ",\"executionTimeUs\":" << duration 
         << ",\"path\":[";
         
    for (size_t i = 0; i < path.size(); ++i) {
        cout << path[i];
        if (i < path.size() - 1) cout << ",";
    }
    cout << "]}" << endl;

    return 0;
}