import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface PollData {
  id: number;
  title: string;
  creator: string;
  timestamp: number;
  encryptedCount: number;
  publicValue1: number;
  publicValue2: number;
  isVerified: boolean;
  decryptedValue?: number;
  description: string;
  category: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [polls, setPolls] = useState<PollData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newPollData, setNewPollData] = useState({ title: "", description: "", category: "governance", voteValue: "", weight: "" });
  const [selectedPoll, setSelectedPoll] = useState<PollData | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [userHistory, setUserHistory] = useState<Array<{action: string, timestamp: number, details: string}>>([]);
  const [showFAQ, setShowFAQ] = useState(false);
  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevm = async () => {
      if (!isConnected || isInitialized) return;
      try {
        await initialize();
      } catch (error) {
        console.error('FHEVM init error:', error);
      }
    };
    initFhevm();
  }, [isConnected, isInitialized, initialize]);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const contract = await getContractReadOnly();
        if (!contract) {
          setPolls([]);
          return;
        }
        const businessIds = await contract.getAllBusinessIds();
        const pollsList: PollData[] = [];
        for (const businessId of businessIds) {
          try {
            const businessData = await contract.getBusinessData(businessId);
            pollsList.push({
              id: parseInt(businessId.replace('poll-', '')) || Date.now(),
              title: businessData.name,
              creator: businessData.creator,
              timestamp: Number(businessData.timestamp),
              encryptedCount: 0,
              publicValue1: Number(businessData.publicValue1) || 0,
              publicValue2: Number(businessData.publicValue2) || 0,
              isVerified: businessData.isVerified,
              decryptedValue: Number(businessData.decryptedValue) || 0,
              description: businessData.description,
              category: "governance"
            });
          } catch (e) {
            console.error('Error loading poll:', e);
          }
        }
        setPolls(pollsList);
      } catch (e) {
        console.error('Failed to load:', e);
        setPolls([]);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [isConnected]);

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create polls" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createPoll = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingPoll(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting vote with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      const voteValue = parseInt(newPollData.voteValue) || 0;
      const businessId = `poll-${Date.now()}`;
      const encryptedResult = await encrypt(await contract.getAddress(), address, voteValue);
      const tx = await contract.createBusinessData(
        businessId,
        newPollData.title,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newPollData.weight) || 1,
        0,
        newPollData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting confirmation..." });
      await tx.wait();
      addUserHistory("Created poll", businessId);
      setTransactionStatus({ visible: true, status: "success", message: "Poll created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      const loadData = async () => {
        const contract = await getContractReadOnly();
        if (!contract) return;
        const businessIds = await contract.getAllBusinessIds();
        const pollsList: PollData[] = [];
        for (const id of businessIds) {
          const data = await contract.getBusinessData(id);
          pollsList.push({
            id: parseInt(id.replace('poll-', '')) || Date.now(),
            title: data.name,
            creator: data.creator,
            timestamp: Number(data.timestamp),
            encryptedCount: 0,
            publicValue1: Number(data.publicValue1) || 0,
            publicValue2: Number(data.publicValue2) || 0,
            isVerified: data.isVerified,
            decryptedValue: Number(data.decryptedValue) || 0,
            description: data.description,
            category: "governance"
          });
        }
        setPolls(pollsList);
      };
      loadData();
      setShowCreateModal(false);
      setNewPollData({ title: "", description: "", category: "governance", voteValue: "", weight: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected") 
        ? "Transaction rejected" 
        : "Creation failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingPoll(false); 
    }
  };

  const handleDecryptClick = async (pollId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(pollId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        await contractRead.getAddress(),
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      const loadData = async () => {
        const contract = await getContractReadOnly();
        if (!contract) return;
        const businessIds = await contract.getAllBusinessIds();
        const pollsList: PollData[] = [];
        for (const id of businessIds) {
          const data = await contract.getBusinessData(id);
          pollsList.push({
            id: parseInt(id.replace('poll-', '')) || Date.now(),
            title: data.name,
            creator: data.creator,
            timestamp: Number(data.timestamp),
            encryptedCount: 0,
            publicValue1: Number(data.publicValue1) || 0,
            publicValue2: Number(data.publicValue2) || 0,
            isVerified: data.isVerified,
            decryptedValue: Number(data.decryptedValue) || 0,
            description: data.description,
            category: "governance"
          });
        }
        setPolls(pollsList);
      };
      await loadData();
      addUserHistory("Decrypted poll", businessId);
      setTransactionStatus({ visible: true, status: "success", message: "Decrypted!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const addUserHistory = (action: string, details: string) => {
    const newEntry = {
      action,
      timestamp: Date.now(),
      details
    };
    setUserHistory(prev => [newEntry, ...prev.slice(0, 9)]);
  };

  const handleIsAvailable = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const result = await contract.isAvailable();
      if (result) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const filteredPolls = polls.filter(poll => {
    const matchesSearch = poll.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         poll.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = filterCategory === "all" || poll.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  const stats = {
    totalPolls: polls.length,
    verifiedPolls: polls.filter(p => p.isVerified).length,
    totalVotes: polls.reduce((sum, p) => sum + (p.publicValue1 || 0), 0),
    uniqueCreators: new Set(polls.map(p => p.creator)).size
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="loading-spinner"></div>
      <p>Loading FHE DAO Polls...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-section">
          <h1>Private DAO Polls</h1>
          <p>FHE-Encrypted Private Voting</p>
        </div>
        <div className="header-actions">
          <button onClick={handleIsAvailable} className="status-btn">Check Status</button>
          <button onClick={handleCreateClick} className="create-btn">+ New Poll</button>
          <div className="wallet-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      <div className="stats-section">
        <div className="stat-card">
          <div className="stat-icon">📊</div>
          <div className="stat-content">
            <h3>Total Polls</h3>
            <p className="stat-number">{stats.totalPolls}</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">✅</div>
          <div className="stat-content">
            <h3>Verified</h3>
            <p className="stat-number">{stats.verifiedPolls}</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">🗳️</div>
          <div className="stat-content">
            <h3>Total Votes</h3>
            <p className="stat-number">{stats.totalVotes}</p>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">👥</div>
          <div className="stat-content">
            <h3>Creators</h3>
            <p className="stat-number">{stats.uniqueCreators}</p>
          </div>
        </div>
      </div>

      <div className="controls-section">
        <div className="search-box">
          <input 
            type="text" 
            placeholder="Search polls..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="filter-buttons">
          <button 
            className={filterCategory === "all" ? "active" : ""}
            onClick={() => setFilterCategory("all")}
          >
            All
          </button>
          <button 
            className={filterCategory === "governance" ? "active" : ""}
            onClick={() => setFilterCategory("governance")}
          >
            Governance
          </button>
        </div>
        <div className="view-options">
          <button onClick={() => setShowFAQ(!showFAQ)}>
            {showFAQ ? "Hide FAQ" : "Show FAQ"}
          </button>
        </div>
      </div>

      {showFAQ && (
        <div className="faq-section">
          <h3>Frequently Asked Questions</h3>
          <div className="faq-item">
            <h4>What is FHE encryption?</h4>
            <p>Fully Homomorphic Encryption allows computation on encrypted data without decryption.</p>
          </div>
          <div className="faq-item">
            <h4>How are votes kept private?</h4>
            <p>Votes are encrypted on-chain and only decrypted when verification is requested.</p>
          </div>
          <div className="faq-item">
            <h4>Who can create polls?</h4>
            <p>Any connected wallet can create polls with encrypted vote values.</p>
          </div>
        </div>
      )}

      <div className="main-content">
        <div className="polls-grid">
          {filteredPolls.length === 0 ? (
            <div className="empty-state">
              <p>No polls found. Create the first one!</p>
              <button onClick={handleCreateClick} className="create-btn">Create Poll</button>
            </div>
          ) : (
            filteredPolls.map((poll, index) => (
              <div 
                className={`poll-card ${selectedPoll?.id === poll.id ? "selected" : ""}`} 
                key={index}
                onClick={() => setSelectedPoll(poll)}
              >
                <div className="poll-header">
                  <h3>{poll.title}</h3>
                  <span className={`status-badge ${poll.isVerified ? "verified" : "pending"}`}>
                    {poll.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                  </span>
                </div>
                <p className="poll-description">{poll.description}</p>
                <div className="poll-meta">
                  <span>Creator: {poll.creator.substring(0, 6)}...{poll.creator.substring(38)}</span>
                  <span>Votes: {poll.publicValue1}</span>
                </div>
                <div className="poll-actions">
                  <button 
                    className="decrypt-btn"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await handleDecryptClick(`poll-${poll.id}`);
                    }}
                    disabled={poll.isVerified}
                  >
                    {poll.isVerified ? "Decrypted" : "Decrypt"}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="sidebar">
          <div className="history-section">
            <h3>Recent Activity</h3>
            {userHistory.length === 0 ? (
              <p className="empty-history">No activity yet</p>
            ) : (
              <div className="history-list">
                {userHistory.map((entry, index) => (
                  <div className="history-item" key={index}>
                    <span className="history-action">{entry.action}</span>
                    <span className="history-time">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="chart-section">
            <h3>Poll Statistics</h3>
            <div className="chart-container">
              <div className="chart-bar" style={{height: `${(stats.verifiedPolls / Math.max(stats.totalPolls, 1)) * 100}%`}}>
                <span>Verified</span>
              </div>
              <div className="chart-bar" style={{height: `${((stats.totalPolls - stats.verifiedPolls) / Math.max(stats.totalPolls, 1)) * 100}%`}}>
                <span>Encrypted</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create New Poll</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-btn">&times;</button>
            </div>
            <div className="modal-body">
              <div className="input-group">
                <label>Poll Title</label>
                <input 
                  type="text" 
                  value={newPollData.title}
                  onChange={(e) => setNewPollData({...newPollData, title: e.target.value})}
                  placeholder="Enter poll title"
                />
              </div>
              <div className="input-group">
                <label>Description</label>
                <textarea 
                  value={newPollData.description}
                  onChange={(e) => setNewPollData({...newPollData, description: e.target.value})}
                  placeholder="Describe your poll"
                />
              </div>
              <div className="input-row">
                <div className="input-group">
                  <label>Vote Value (FHE Encrypted)</label>
                  <input 
                    type="number" 
                    value={newPollData.voteValue}
                    onChange={(e) => setNewPollData({...newPollData, voteValue: e.target.value})}
                    placeholder="Integer only"
                  />
                </div>
                <div className="input-group">
                  <label>Weight (Public)</label>
                  <input 
                    type="number" 
                    value={newPollData.weight}
                    onChange={(e) => setNewPollData({...newPollData, weight: e.target.value})}
                    placeholder="Vote weight"
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createPoll} 
                disabled={creatingPoll || isEncrypting}
                className="submit-btn"
              >
                {creatingPoll || isEncrypting ? "Encrypting..." : "Create Poll"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedPoll && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>{selectedPoll.title}</h2>
              <button onClick={() => setSelectedPoll(null)} className="close-btn">&times;</button>
            </div>
            <div className="modal-body">
              <div className="detail-section">
                <p>{selectedPoll.description}</p>
                <div className="detail-grid">
                  <div className="detail-item">
                    <span>Creator</span>
                    <strong>{selectedPoll.creator}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Created</span>
                    <strong>{new Date(selectedPoll.timestamp * 1000).toLocaleString()}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Vote Weight</span>
                    <strong>{selectedPoll.publicValue1}</strong>
                  </div>
                  <div className="detail-item">
                    <span>Status</span>
                    <strong>{selectedPoll.isVerified ? "Decrypted" : "Encrypted"}</strong>
                  </div>
                </div>
                {selectedPoll.isVerified && selectedPoll.decryptedValue !== undefined && (
                  <div className="decrypted-value">
                    <h4>Decrypted Vote Value</h4>
                    <div className="value-display">{selectedPoll.decryptedValue}</div>
                  </div>
                )}
              </div>
              <div className="action-section">
                <button 
                  className="decrypt-btn"
                  onClick={async () => {
                    const result = await handleDecryptClick(`poll-${selectedPoll.id}`);
                    if (result !== null) {
                      setSelectedPoll({...selectedPoll, isVerified: true, decryptedValue: result});
                    }
                  }}
                  disabled={selectedPoll.isVerified}
                >
                  {selectedPoll.isVerified ? "Already Decrypted" : "Decrypt with FHE"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="notification">
          <div className={`notification-content ${transactionStatus.status}`}>
            {transactionStatus.status === "pending" && <div className="spinner"></div>}
            {transactionStatus.status === "success" && <span>✓</span>}
            {transactionStatus.status === "error" && <span>✗</span>}
            {transactionStatus.message}
          </div>
        </div>
      )}
    </div>
  );
};

export default App;