import { useEffect, useState, useRef } from 'react'


import './App.css'

function App() {

  const [peerId, setPeerId] = useState<string | null>(null);
  const [connection, setConnection] = useState<WebSocket | null>(null);
  const [status, setStatus] = useState<string>('Offline');
  const [peerConnection, setPeerConnection] = useState<RTCPeerConnection | null>(null);
  const [targetPeerId, setTargetPeerId] = useState<string | null>(null);
  const [dataChannel, setDataChannel] = useState<RTCDataChannel | null>(null);
  const [message, setMessage] = useState<string>('');
  const [receivedMessages, setReceivedMessages] = useState<string[]>([]);

  
  // Use refs to avoid stale closure
  const connectionRef = useRef<WebSocket | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  
  // Keep refs in sync with state
  useEffect(() => { connectionRef.current = connection; }, [connection]);
  useEffect(() => { peerConnectionRef.current = peerConnection; }, [peerConnection]);
  useEffect(() => { dataChannelRef.current = dataChannel; }, [dataChannel]);
  

  const signalingServerUrl = 'ws://localhost:8080/signaling';
  const configuration = {
    'iceServers': []
  };

  const connect = () => {
    const ws = new WebSocket(signalingServerUrl);

    ws.onopen = () => {
      console.log('Connected to signaling server');
      setConnection(ws);
      setStatus('Online');
    };
    ws.onmessage = async (message) => {
      const response = JSON.parse(message.data);
      console.log(`Received message from: ${response.from} of type: ${response.type}`);

      if (response.type === 'connected') {
        setPeerId(response.data);
      }

      // Handle incoming signaling messages here
      // Handle signaling messages
      if (response.type === 'offer') {
        await handleOffer(response);
      } else if (response.type === 'answer') {
        await handleAnswer(response);
      } else if (response.type === 'ice-candidate') {
        await handleIceCandidate(response);
      }
    };
    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
      setStatus('Error');
    };
    ws.onclose = () => {
      console.log('Disconnected from signaling server');
      setStatus('Offline');
    };
    
  }



  const connectWithPeer = async () => {
    setTargetPeerId((document.getElementById('connectPeerId') as HTMLInputElement).value);
    const pc = new RTCPeerConnection(configuration);
    setPeerConnection(pc);

    pc.onicecandidate = (event) => {
        if (event.candidate && connectionRef.current) {
          const message = {
            type: 'ice-candidate',
            from: peerId,
            to: targetPeerId,
            data: event.candidate
          };
          connectionRef.current.send(JSON.stringify(message));
        }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('Peers connected!');
      }
    };
    // Create data channel
    const dataChannel = pc.createDataChannel('chat');
    dataChannel.onopen = () => {
      console.log('Data channel is open');
      setDataChannel(dataChannel);
    };
    dataChannel.onmessage = (event) => {
      console.log('Received message:', event.data);
      setReceivedMessages(prevMessages => [...prevMessages, event.data]);
    };

    // Create an offer
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    // Send the offer to the target peer via signaling server
    if (connectionRef.current) {
      const message = {
        type: 'offer',
        to: targetPeerId,
        from: peerId,
        data: offer
      };
      connectionRef.current.send(JSON.stringify(message));
    }
  }

  const handleOffer = async (message: any) => {
    console.log('Received offer:', message.data);

    const pc = new RTCPeerConnection(configuration);
    setPeerConnection(pc);

    console.log('Created RTCPeerConnection for incoming offer');

    pc.onicecandidate = (event) => {
        if (event.candidate && connectionRef.current) {
          const response = {
            type: 'ice-candidate',
            from: peerId,
            to: message.from,
            data: event.candidate
          };
          connectionRef.current.send(JSON.stringify(response));
        }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('Peers connected!');
      }
    };

    pc.ondatachannel = (event) => {
      const dataChannel = event.channel;
      dataChannel.onopen = () => {
        console.log('Data channel is open');
        setDataChannel(dataChannel);
      };
      dataChannel.onmessage = (event) => {
        console.log('Received message:', event.data);
        setReceivedMessages(prevMessages => [...prevMessages, event.data]);
      };
    }

    await pc.setRemoteDescription(new RTCSessionDescription(message.data));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    console.log('Created and set local description with answer');

    // Send the answer back to the offering peer
    console.log('Sending answer back to peer: ', message.from);
    if (connectionRef.current) {
      const response = {
        type: 'answer',
        from: peerId,
        to: message.from,
        data: answer
      };
      connectionRef.current.send(JSON.stringify(response));
    } else {
      console.error('No connection to signaling server');
    }
    console.log('Sent answer back to offering peer');
  }

  const handleAnswer = async (message: any) => {
    console.log('Received answer:', message.data);
    if (peerConnectionRef.current) {
      await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(message.data));
    }
  }

  const handleIceCandidate = async (message: any) => {
    console.log('Received ICE candidate:', message.data);
    if (peerConnectionRef.current && message.data) {
      try {
        await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(message.data));
      } catch (e) {
        console.error('Error adding received ice candidate', e);
      }
    }
  }

  const sendMessage = () => {
      if (dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
        dataChannelRef.current.send(message);
        console.log('Sent message:', message);
      } else {
        console.error('Data channel is not open');
      }
  }


  useEffect(() => {
    console.log('Attempting to connect to signaling server...');
    connect();
  }, []);

  

  return (
    <>
      <div className='conn-div'>
        <h2>{status}</h2>
        {peerId && <p>Peer ID: {peerId}</p>}
        <input type='text' id="connectPeerId" onChange={(e) => setTargetPeerId(e.target.value)} placeholder="Enter peer ID to connect"/>
        <button id="connectButton" onClick={connectWithPeer}>
          Connect
        </button>
        <textarea id='message' onChange={(e) => setMessage(e.target.value)}/>
        <button id='sendMessageButton' onClick={sendMessage}>
          Send Message
        </button>
        <div  className='received-messages-div'>
          <h3>Received Messages:</h3>
          <ul>
            {receivedMessages.map((msg, index) => (
              <li key={index}>{msg}</li>
            ))}
          </ul>
        </div>
      </div>
    </>
  )
}

export default App
