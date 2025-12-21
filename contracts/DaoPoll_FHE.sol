pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract DaoPoll_FHE is ZamaEthereumConfig {
    
    struct Poll {
        string title;                    
        euint32 encryptedVote;        
        uint256 startTime;          
        uint256 endTime;          
        string description;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedResult; 
        bool isTallied; 
    }
    

    mapping(string => Poll) public polls;
    
    string[] public pollIds;
    
    event PollCreated(string indexed pollId, address indexed creator);
    event PollTallied(string indexed pollId, uint32 decryptedResult);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createPoll(
        string calldata pollId,
        string calldata title,
        externalEuint32 encryptedVote,
        bytes calldata inputProof,
        uint256 startTime,
        uint256 endTime,
        string calldata description
    ) external {
        require(bytes(polls[pollId].title).length == 0, "Poll already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedVote, inputProof)), "Invalid encrypted input");
        
        polls[pollId] = Poll({
            title: title,
            encryptedVote: FHE.fromExternal(encryptedVote, inputProof),
            startTime: startTime,
            endTime: endTime,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedResult: 0,
            isTallied: false
        });
        
        FHE.allowThis(polls[pollId].encryptedVote);
        
        FHE.makePubliclyDecryptable(polls[pollId].encryptedVote);
        
        pollIds.push(pollId);
        
        emit PollCreated(pollId, msg.sender);
    }
    
    function tallyPoll(
        string calldata pollId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(polls[pollId].title).length > 0, "Poll does not exist");
        require(!polls[pollId].isTallied, "Poll already tallied");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(polls[pollId].encryptedVote);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        polls[pollId].decryptedResult = decodedValue;
        polls[pollId].isTallied = true;
        
        emit PollTallied(pollId, decodedValue);
    }
    
    function getEncryptedVote(string calldata pollId) external view returns (euint32) {
        require(bytes(polls[pollId].title).length > 0, "Poll does not exist");
        return polls[pollId].encryptedVote;
    }
    
    function getPoll(string calldata pollId) external view returns (
        string memory title,
        uint256 startTime,
        uint256 endTime,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isTallied,
        uint32 decryptedResult
    ) {
        require(bytes(polls[pollId].title).length > 0, "Poll does not exist");
        Poll storage data = polls[pollId];
        
        return (
            data.title,
            data.startTime,
            data.endTime,
            data.description,
            data.creator,
            data.timestamp,
            data.isTallied,
            data.decryptedResult
        );
    }
    
    function getAllPollIds() external view returns (string[] memory) {
        return pollIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}