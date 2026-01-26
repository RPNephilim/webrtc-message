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
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  
  // Use refs to avoid stale closure
  const connectionRef = useRef<WebSocket | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerIdRef = useRef<string>(null)
  const targetPeerIdRef = useRef<string>(null)
  
  // Keep refs in sync with state
  useEffect(() => { connectionRef.current = connection; }, [connection]);
  useEffect(() => { peerConnectionRef.current = peerConnection; }, [peerConnection]);
  useEffect(() => { dataChannelRef.current = dataChannel; }, [dataChannel]);
  useEffect(() => { peerIdRef.current = peerId; }, [peerId]);
  useEffect(() => { targetPeerIdRef.current = targetPeerId; }, [targetPeerId]);
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }

    return () => {
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = null;
      }
    }
  }, [localStream]);
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }

    return () => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = null;
      }
    }
  }, [remoteStream]);

  

  const signalingServerUrl = 'ws://192.168.1.13:1111/signaling';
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
      } else if (response.type === 'peer-registered') {
        console.log("Successfully registered Peer!!!");
        setStatus("Registered")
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

  const registerPeer = () => {
    if (connectionRef.current && peerIdRef.current) {
      const registerMessage = {
        type: "register",
        from: peerIdRef.current
      }
      connectionRef.current.send(JSON.stringify(registerMessage));
      console.log("Sent registration request");
    } else {
      console.log("Error registering peer!!!")
    }
  }

  const connectWithPeer = async () => {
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

    pc.ontrack = (event) => {
      console.log('🎥 [connectWithPeer] Received remote track:', event.track.kind, 'from stream:', event.streams[0].id);
      setRemoteStream(event.streams[0]);
    }
    // Create data channel
    const dataChannel = pc.createDataChannel('chat');
    dataChannel.onopen = () => {
      console.log('Data channel is open');
      setDataChannel(dataChannel);
    };
    dataChannel.onclose = () => {
      console.warn('⚠️ Data channel CLOSED');
    };
    dataChannel.onerror = (error) => {
      console.error('❌ Data channel ERROR:', error);
    };
    dataChannel.onmessage = (event) => {
      console.log('[Initiator] Received message:', event.data);
      if (event.data === 'stream') {
        console.log('[Initiator] Received stream request - starting stream');
        startStream().catch(console.error);
      } else {
        setReceivedMessages(prevMessages => [...prevMessages, event.data]);
      }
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

    // Check if this is a renegotiation (we already have a peer connection)
    if (peerConnectionRef.current && peerConnectionRef.current.signalingState !== 'closed') {
      console.log('Handling renegotiation offer');
      
      // Check data channel state before renegotiation
      if (dataChannelRef.current) {
        console.log('Data channel state BEFORE renegotiation:', {
          readyState: dataChannelRef.current.readyState,
          label: dataChannelRef.current.label
        });
      }
      
      await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(message.data));
      const answer = await peerConnectionRef.current.createAnswer();
      await peerConnectionRef.current.setLocalDescription(answer);

      // Check data channel state after renegotiation
      if (dataChannelRef.current) {
        console.log('Data channel state AFTER renegotiation:', {
          readyState: dataChannelRef.current.readyState,
          label: dataChannelRef.current.label
        });
      } else {
        console.warn('⚠️ Data channel is NULL after renegotiation!');
      }

      console.log(`peerId: ${peerId}, ${message.to}, ${message.from}`)
      if (connectionRef.current) {
        const response = {
          type: 'answer',
          from: peerId,
          to: message.from,
          data: answer
        };
        connectionRef.current.send(JSON.stringify(response));
        console.log('Sent renegotiation answer');
      }
      return;
    }

    // Initial offer - create new peer connection
    console.log('Handling initial offer');

    // Set the target peer ID to the peer who sent the offer
    setTargetPeerId(message.from);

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

    pc.ontrack = (event) => {
      setRemoteStream(event.streams[0]);
    }

    pc.ondatachannel = (event) => {
      const dataChannel = event.channel;
      dataChannel.onopen = () => {
        console.log('Data channel is open');
        setDataChannel(dataChannel);
      };
      dataChannel.onclose = () => {
        console.warn('⚠️ Data channel CLOSED');
      };
      dataChannel.onerror = (error) => {
        console.error('❌ Data channel ERROR:', error);
      };
      dataChannel.onmessage = (event) => {
        console.log('[Responder] Received message:', event.data);
        if (event.data === 'stream') {
          console.log('[Responder] Received stream request - starting stream');
          startStream().catch(console.error);
        } else {
          setReceivedMessages(prevMessages => [...prevMessages, event.data]);
        }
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


  const requestStream = () => {
    if (dataChannelRef.current && dataChannelRef.current.readyState === 'open') {
        dataChannelRef.current.send("stream");
        console.log('Sent stream request')
      } else {
        console.error('Data channel is not open');
      }
  }

  const startStream = async () => {
    const displayMediaOptions = {
    audio: true,
    video: {
      width: { ideal: 1366 },
      height: { ideal: 768 },
      frameRate: { ideal: 60, max: 60 },
      latency: 0
    }
  };
    const stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);
    console.log('User media selected');
    
    // Add tracks with encoding parameters for better quality
    stream.getTracks().forEach(track => {
      const sender = peerConnectionRef.current!.addTrack(track, stream);
      
      // Configure encoding parameters for video tracks
      if (track.kind === 'video') {

        (track as any).contentHint = 'motion'
        const params = sender.getParameters();
        if (!params.encodings) {
          params.encodings = [{}];
        }
        // Set high bitrate for smooth 1080p60 - adjust based on network
        params.encodings[0].maxBitrate = 35000000; // 8 Mbps
        params.encodings[0].maxFramerate = 60;
        sender.setParameters(params).catch(err => console.error('Error setting encoding params:', err));
      }
    })

    const offer = await peerConnectionRef.current!.createOffer();
    await peerConnectionRef.current?.setLocalDescription(offer);
    console.log(`peerId: ${peerIdRef.current}, targetPeerId: ${targetPeerIdRef.current}`)

    if (connectionRef.current) {
      const payload = {
        type: 'offer',
        from: peerIdRef.current,
        to: targetPeerIdRef.current,
        data: offer
      }
      connectionRef.current.send(JSON.stringify(payload));
      console.log('Sent renegotiation offer')
    }

    setLocalStream(stream);
  }

  useEffect(() => {
    console.log('Attempting to connect to signaling server...');
    connect();
  }, []);

  

  return (
    <>
      <div className='conn-div'>
        <h2>{status}</h2>
        <input type='text' id='peerId' onChange={(e) => setPeerId(e.target.value)} placeholder='Enter your ID'/>
        <button id='registerButton' onClick={registerPeer}>Register</button>
        {peerIdRef.current && <p>Peer Id: {peerIdRef.current}</p>}
        <input type='text' id="connectPeerId" onChange={(e) => setTargetPeerId(e.target.value)} placeholder="Enter peer's ID to connect"/>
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
        <div className='video-stream-div'>
          <h3>Remote Stream</h3>
          <video ref={remoteVideoRef} width={480} height={360} autoPlay playsInline controls/>
        </div>
        <button id='requestStream' onClick={requestStream}>Get Remote Stream</button>
      </div>
    </>
  )
}

export default App
