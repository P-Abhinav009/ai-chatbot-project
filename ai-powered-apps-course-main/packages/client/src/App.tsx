import ChatBot from './components/chat/ChatBot';

function App() {
   console.log('Rendering App component');
   return (
      <div className="p-4 h-screen w-full">
         <ChatBot />
      </div>
   );
}

export default App;
